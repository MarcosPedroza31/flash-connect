-- Entrada de produtos (nota de compra): o app monta a entrada com os dados da nota
-- (XML ou foto lida pela IA) e os IMEIs de cada unidade (foto da caixa ou bipe).
-- Fica aguardando aprovação; o robô lança em Fiscal › Nota de entrada no Tenfront.

create table if not exists public.stock_entries (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  origem text not null check (origem in ('xml','foto','manual')),
  fornecedor jsonb not null,           -- { documento, nome }
  nota jsonb not null,                 -- { numero, serie, chave, emissao, valor_total_cents }
  itens jsonb not null,                -- [{ descricao, sku, quantidade, custo_cents, identificado, unidades: [{ imei, imei2, serial }] }]
  xml text,                            -- XML original, quando houver (o robô importa por ele)
  total_cents bigint not null check (total_cents >= 0),
  status text not null default 'enviada' check (status in ('enviada','concluida','falhou','cancelada')),
  notes text,
  job_id uuid references public.automation_jobs(id),
  tenfront_ref text,
  requested_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists t_stock_entries on public.stock_entries;
create trigger t_stock_entries before update on public.stock_entries for each row execute function public.touch_updated_at();
alter table public.stock_entries enable row level security;
drop policy if exists stock_entries_read on public.stock_entries;
create policy stock_entries_read on public.stock_entries for select to authenticated
  using (public.tem_permissao('compras.gerir') or public.tem_permissao('automacao.ver'));
grant select on public.stock_entries to authenticated;

insert into public.feature_flags (key, enabled, description)
values ('entrada', true, 'Entrada de produtos por nota e IMEIs')
on conflict (key) do nothing;

create or replace function public.criar_entrada_produtos(p jsonb)
returns public.stock_entries
language plpgsql security definer set search_path = public as $$
declare
  st public.stores;
  e public.stock_entries;
  j public.automation_jobs;
  itens jsonb := coalesce(p->'itens', '[]'::jsonb);
  total bigint;
  x jsonb;
  imeis text[];
  chave text := nullif(regexp_replace(coalesce(p->'nota'->>'chave', ''), '\D', '', 'g'), '');
begin
  if not public.tem_permissao('compras.gerir') then raise exception 'sem permissao' using errcode = '42501'; end if;
  select * into st from public.stores where id = (p->>'store_id')::uuid and active;
  if not found then raise exception 'loja invalida'; end if;
  if coalesce(trim(p->'fornecedor'->>'nome'), '') = '' then raise exception 'informe o fornecedor'; end if;
  if jsonb_array_length(itens) = 0 then raise exception 'adicione pelo menos um produto'; end if;
  if chave is not null and length(chave) <> 44 then raise exception 'chave de acesso deve ter 44 digitos'; end if;

  -- Cada item identificado precisa de um IMEI/serial por unidade.
  for x in select * from jsonb_array_elements(itens) loop
    if coalesce((x->>'quantidade')::int, 0) <= 0 then raise exception 'quantidade invalida em %', x->>'descricao'; end if;
    if coalesce((x->>'identificado')::boolean, false)
       and jsonb_array_length(coalesce(x->'unidades', '[]'::jsonb)) <> (x->>'quantidade')::int then
      raise exception 'faltam IMEIs em % (% de %)', x->>'descricao', jsonb_array_length(coalesce(x->'unidades', '[]'::jsonb)), x->>'quantidade';
    end if;
  end loop;

  select array_agg(v) into imeis from (
    select coalesce(nullif(u->>'imei', ''), u->>'serial') v
    from jsonb_array_elements(itens) i, jsonb_array_elements(coalesce(i->'unidades', '[]'::jsonb)) u) s where v is not null;
  if imeis is not null and cardinality(imeis) <> (select count(distinct v) from unnest(imeis) v) then
    raise exception 'IMEI repetido na entrada';
  end if;

  if chave is not null and exists (select 1 from public.stock_entries where nota->>'chave' = chave and status <> 'cancelada') then
    raise exception 'esta nota ja foi enviada';
  end if;

  select coalesce(sum((i->>'quantidade')::bigint * coalesce((i->>'custo_cents')::bigint, 0)), 0) into total from jsonb_array_elements(itens) i;

  insert into public.stock_entries (store_id, origem, fornecedor, nota, itens, xml, total_cents, notes)
  values (st.id, coalesce(p->>'origem', 'manual'), p->'fornecedor',
          jsonb_set(coalesce(p->'nota', '{}'::jsonb), '{chave}', coalesce(to_jsonb(chave), 'null'::jsonb)),
          itens, nullif(p->>'xml', ''), total, nullif(trim(p->>'notes'), ''))
  returning * into e;

  insert into public.automation_jobs (job_type, status, idempotency_key, payload, requested_by, store_id)
  values ('lancar_entrada_tenfront', 'aguardando_aprovacao', 'entrada:' || e.id,
    jsonb_build_object('stock_entry_id', e.id, 'loja_codigo', st.code, 'loja_nome', st.name,
      'origem', e.origem, 'fornecedor', e.fornecedor, 'nota', e.nota, 'itens', e.itens,
      'tem_xml', e.xml is not null, 'total_cents', total, 'observacao', e.notes),
    auth.uid(), st.id)
  returning * into j;

  update public.stock_entries set job_id = j.id where id = e.id returning * into e;
  insert into public.audit_logs (actor_id, action, target, operation_id, result)
  values (auth.uid(), 'stock_entry.create', st.code, e.id::text, 'aguardando_aprovacao');
  return e;
end $$;
revoke execute on function public.criar_entrada_produtos(jsonb) from public, anon;
grant execute on function public.criar_entrada_produtos(jsonb) to authenticated;

-- Entrada acompanha a tarefa do robô.
create or replace function public.sync_stock_entry_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.job_type = 'lancar_entrada_tenfront' and new.status is distinct from old.status then
    update public.stock_entries
       set status = case new.status when 'concluida' then 'concluida' when 'falhou' then 'falhou' when 'cancelada' then 'cancelada' else status end,
           tenfront_ref = coalesce(new.external_ref, tenfront_ref)
     where job_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists t_jobs_entry_status on public.automation_jobs;
create trigger t_jobs_entry_status after update on public.automation_jobs for each row execute function public.sync_stock_entry_status();
