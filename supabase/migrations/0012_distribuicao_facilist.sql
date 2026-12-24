-- Preços da distribuição (Facilist). O robô lê o catálogo e grava por aqui.
-- Decisão do dono: toda a equipe vê os preços; o NOME do fornecedor (e o local, que
-- também o identifica) só para quem tem `distribuicao.fornecedor` (proprietário).
-- A trava é do banco: as tabelas só abrem para essa permissão, e a equipe lê os
-- preços pela função `distribuicao_precos`, que não devolve nada do fornecedor.
-- Nada disto liga a leitura diária (ver docs/facilist.md). Não há 0011 na main:
-- ela é da entrada de produtos, em outra branch.

insert into public.permissions (code, description) values
  ('distribuicao.fornecedor', 'Ver o nome do fornecedor na distribuição')
on conflict (code) do update set description = excluded.description;

insert into public.role_permissions (role_id, permission_code)
  select id, 'distribuicao.ver' from public.roles
on conflict do nothing;
insert into public.role_permissions (role_id, permission_code)
  select id, 'distribuicao.fornecedor' from public.roles where key = 'proprietario'
on conflict do nothing;

create table public.distribution_suppliers (
  external_id text primary key,        -- id do fornecedor no Facilist
  name text not null,
  location text,
  updated_at timestamptz not null default now()
);

create table public.distribution_products (
  external_id text primary key,        -- id do produto no Facilist
  name text not null,
  category text,
  subcategory text,
  updated_at timestamptz not null default now()
);

-- Uma linha por oferta em cada leitura: a leitura mais nova é o preço atual, as
-- anteriores são o histórico.
create table public.distribution_offers (
  id bigint generated always as identity primary key,
  sync_run_id bigint not null references public.sync_runs(id) on delete cascade,
  product_id text not null references public.distribution_products(external_id) on delete cascade,
  supplier_id text not null references public.distribution_suppliers(external_id) on delete cascade,
  price_cents bigint not null check (price_cents > 0),
  quoted_at timestamptz not null,      -- quando o fornecedor atualizou ou confirmou
  origin text,
  note text,
  sold_out boolean not null default false
);
create index on public.distribution_offers (sync_run_id, product_id, price_cents);

alter table public.distribution_suppliers enable row level security;
alter table public.distribution_products enable row level security;
alter table public.distribution_offers enable row level security;
create policy dist_suppliers_read on public.distribution_suppliers for select to authenticated
  using (public.tem_permissao('distribuicao.fornecedor'));
create policy dist_offers_read on public.distribution_offers for select to authenticated
  using (public.tem_permissao('distribuicao.fornecedor'));
create policy dist_products_read on public.distribution_products for select to authenticated
  using (public.tem_permissao('distribuicao.ver'));
-- Só leitura pela API: quem escreve é a função do agente.
revoke all on public.distribution_suppliers, public.distribution_products, public.distribution_offers from anon, authenticated;
grant select on public.distribution_suppliers, public.distribution_products, public.distribution_offers to authenticated;

-- Grava uma leitura completa, tudo ou nada. Chamada só pela Edge Function agent-gateway.
create or replace function public.agent_gravar_distribuicao(p_agent_id uuid, p_job_id uuid, p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare run bigint; n integer; np integer;
begin
  if not exists (select 1 from public.automation_jobs where id = p_job_id and agent_id = p_agent_id
                   and job_type = 'sincronizar_facilist' and status = 'em_execucao') then
    raise exception 'tarefa nao pertence a este agente';
  end if;
  if coalesce(jsonb_array_length(p->'ofertas'), 0) = 0 then raise exception 'leitura sem precos'; end if;

  insert into public.distribution_suppliers (external_id, name, location)
    select distinct on (x->>'id') x->>'id', x->>'nome', nullif(x->>'local', '') from jsonb_array_elements(p->'fornecedores') x
  on conflict (external_id) do update set name = excluded.name, location = excluded.location, updated_at = now();

  insert into public.distribution_products (external_id, name, category, subcategory)
    select distinct on (x->>'id') x->>'id', x->>'nome', x->>'categoria', x->>'subcategoria' from jsonb_array_elements(p->'produtos') x
  on conflict (external_id) do update set name = excluded.name, category = excluded.category, subcategory = excluded.subcategory, updated_at = now();
  get diagnostics np = row_count;

  insert into public.sync_runs (integration_key, status) values ('facilist', 'em_execucao') returning id into run;
  insert into public.distribution_offers (sync_run_id, product_id, supplier_id, price_cents, quoted_at, origin, note, sold_out)
    select run, x->>'produto_id', x->>'fornecedor_id', (x->>'valor_cents')::bigint, (x->>'cotado_em')::timestamptz,
           nullif(x->>'origem', ''), nullif(x->>'observacao', ''), coalesce((x->>'esgotado')::boolean, false)
    from jsonb_array_elements(p->'ofertas') x;
  get diagnostics n = row_count;

  update public.sync_runs set status = 'concluida', finished_at = now(), items = n where id = run;
  update public.integrations set status = 'ok', last_check_at = now(), last_error = null, updated_at = now() where key = 'facilist';
  return jsonb_build_object('ofertas', n, 'produtos', np);
end $$;
revoke execute on function public.agent_gravar_distribuicao(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.agent_gravar_distribuicao(uuid, uuid, jsonb) to service_role;

-- Leitura da equipe. Fornecedor, local e observação só saem com `distribuicao.fornecedor`.
create or replace function public.distribuicao_precos(p_busca text default null, p_categoria text default null, p_limite integer default 60)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  ve boolean := public.tem_permissao('distribuicao.fornecedor');
  atual public.sync_runs;
  anterior public.sync_runs;
  palavras text[] := regexp_split_to_array(lower(trim(coalesce(p_busca, ''))), '\s+');
  res jsonb;
begin
  if not public.tem_permissao('distribuicao.ver') then raise exception 'sem permissao' using errcode = '42501'; end if;

  select * into atual from public.sync_runs where integration_key = 'facilist' and status = 'concluida' order by id desc limit 1;
  if not found then
    return jsonb_build_object('atualizado_em', null, 've_fornecedor', ve, 'categorias', '[]'::jsonb, 'total', 0, 'produtos', '[]'::jsonb);
  end if;
  -- Comparação com a última leitura de um dia anterior.
  select * into anterior from public.sync_runs
   where integration_key = 'facilist' and status = 'concluida'
     and (finished_at at time zone 'America/Bahia')::date < (atual.finished_at at time zone 'America/Bahia')::date
   order by id desc limit 1;

  with validas as (  -- cotações com mais de 2 dias não valem como preço atual
    select o.* from public.distribution_offers o
    where o.sync_run_id = atual.id and not o.sold_out and o.quoted_at >= atual.finished_at - interval '48 hours'
  ), prod as (
    select p.external_id, p.name, p.category, p.subcategory,
           min(o.price_cents) as menor, round(avg(o.price_cents))::bigint as media, max(o.quoted_at) as cotado_em,
           jsonb_agg(
             jsonb_build_object('valor_cents', o.price_cents, 'cotado_em', o.quoted_at)
             || case when ve then jsonb_build_object('fornecedor', s.name, 'local', s.location, 'observacao', o.note) else '{}'::jsonb end
             order by o.price_cents, o.quoted_at desc) as ofertas
    from validas o
    join public.distribution_products p on p.external_id = o.product_id
    join public.distribution_suppliers s on s.external_id = o.supplier_id
    group by p.external_id
  ), achados as (
    select * from prod
    where (p_categoria is null or category = p_categoria)
      -- "pro max" acha "PROMAX": compara sem espaços
      and not exists (select 1 from unnest(palavras) w
                       where w <> '' and position(w in replace(lower(concat(category, subcategory, name)), ' ', '')) = 0)
  ), pagina as (
    select a.*, (select min(o.price_cents) from public.distribution_offers o
                  where o.sync_run_id = anterior.id and o.product_id = a.external_id and not o.sold_out
                    and o.quoted_at >= anterior.finished_at - interval '48 hours') as menor_antes
    from achados a order by category, name limit least(greatest(coalesce(p_limite, 60), 1), 300)
  )
  select jsonb_build_object(
    'atualizado_em', atual.finished_at, 've_fornecedor', ve,
    'categorias', (select coalesce(jsonb_agg(c order by c), '[]'::jsonb) from (select distinct category c from prod where category is not null) t),
    'total', (select count(*) from achados),
    'produtos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', external_id, 'nome', name, 'categoria', category, 'subcategoria', subcategory,
        'menor_cents', menor, 'media_cents', media, 'menor_antes_cents', menor_antes, 'cotado_em', cotado_em, 'ofertas', ofertas)
        order by category, name), '[]'::jsonb) from pagina))
  into res;
  return res;
end $$;
revoke execute on function public.distribuicao_precos(text, text, integer) from public, anon;
grant execute on function public.distribuicao_precos(text, text, integer) to authenticated;

-- Pede uma leitura agora. Prioridade baixa: venda na fila passa na frente.
create or replace function public.pedir_leitura_facilist()
returns uuid
language plpgsql security definer set search_path = public as $$
declare j uuid;
begin
  if not public.tem_permissao('automacao.aprovar') then raise exception 'sem permissao' using errcode = '42501'; end if;
  select id into j from public.automation_jobs
   where job_type = 'sincronizar_facilist' and status in ('pendente', 'na_fila', 'em_execucao') limit 1;
  if found then return j; end if;
  insert into public.automation_jobs (job_type, status, priority, idempotency_key)
  values ('sincronizar_facilist', 'na_fila', 9, 'facilist:' || gen_random_uuid()) returning id into j;
  insert into public.audit_logs (actor_id, action, target, operation_id, result)
  values (auth.uid(), 'distribuicao.pedir_leitura', 'facilist', j::text, 'na_fila');
  return j;
end $$;
revoke execute on function public.pedir_leitura_facilist() from public, anon;
grant execute on function public.pedir_leitura_facilist() to authenticated;
