-- A chave do módulo "Estoque da distribuição" passa a valer no banco: desligada, só quem
-- vê o fornecedor (proprietário) lê os preços, para conferir antes de liberar à equipe.
create or replace function public.distribuicao_precos(p_busca text default null, p_categoria text default null, p_limite integer default 60)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  ve boolean := public.tem_permissao('distribuicao.fornecedor');
  atual public.sync_runs;
  anterior public.sync_runs;
  cotada timestamptz;  -- cotação mais nova da leitura atual
  palavras text[] := regexp_split_to_array(lower(trim(coalesce(p_busca, ''))), '\s+');
  res jsonb;
begin
  if not public.tem_permissao('distribuicao.ver') then raise exception 'sem permissao' using errcode = '42501'; end if;
  if not ve and not exists (select 1 from public.feature_flags where key = 'distribuicao' and enabled) then
    raise exception 'modulo desligado' using errcode = '42501';
  end if;

  select * into atual from public.sync_runs where integration_key = 'facilist' and status = 'concluida' order by id desc limit 1;
  if not found then
    return jsonb_build_object('atualizado_em', null, 've_fornecedor', ve, 'categorias', '[]'::jsonb, 'total', 0, 'produtos', '[]'::jsonb);
  end if;
  -- Comparação com a última leitura de um dia anterior.
  select * into anterior from public.sync_runs
   where integration_key = 'facilist' and status = 'concluida'
     and (finished_at at time zone 'America/Bahia')::date < (atual.finished_at at time zone 'America/Bahia')::date
   order by id desc limit 1;

  select max(quoted_at) into cotada from public.distribution_offers where sync_run_id = atual.id;

  with validas as (
    select o.* from public.distribution_offers o
    where o.sync_run_id = atual.id and not o.sold_out and o.quoted_at >= cotada - interval '48 hours'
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
                    and o.quoted_at >= (select max(quoted_at) from public.distribution_offers where sync_run_id = anterior.id) - interval '48 hours') as menor_antes
    from achados a order by category, name limit least(greatest(coalesce(p_limite, 60), 1), 300)
  )
  select jsonb_build_object(
    'atualizado_em', atual.finished_at, 'cotado_em', cotada, 've_fornecedor', ve,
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
