-- Entrada de produtos, ajustes depois de ver a tela de IMEIs do Importar XML com uma nota real:
-- o robô recebe o XML no payload, cada item identificado leva o produto do Tenfront (vínculo)
-- e a cor, e o agente passa a aceitar a tarefa lancar_entrada_tenfront.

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
    if coalesce((x->>'identificado')::boolean, false)
       and (coalesce(trim(x->>'produto_tenfront'), '') = '' or coalesce(trim(x->>'cor'), '') = '') then
      raise exception 'informe o produto do Tenfront e a cor de %', x->>'descricao';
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
      'xml', e.xml, 'total_cents', total, 'observacao', e.notes),
    auth.uid(), st.id)
  returning * into j;

  update public.stock_entries set job_id = j.id where id = e.id returning * into e;
  insert into public.audit_logs (actor_id, action, target, operation_id, result)
  values (auth.uid(), 'stock_entry.create', st.code, e.id::text, 'aguardando_aprovacao');
  return e;
end $$;
revoke execute on function public.criar_entrada_produtos(jsonb) from public, anon;
grant execute on function public.criar_entrada_produtos(jsonb) to authenticated;


update public.automation_agents
   set capabilities = array_append(capabilities, 'lancar_entrada_tenfront')
 where 'lancar_venda_tenfront' = any (capabilities) and not ('lancar_entrada_tenfront' = any (capabilities));
