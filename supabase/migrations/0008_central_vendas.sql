-- Central de vendas: o app monta o pedido, o gerente aprova e o robô lança no
-- Tenfront pelo Atendimento completo. A venda só fica "concluida" quando a
-- leitura da API do Tenfront acha o atendimento.

alter table public.sale_requests
  add column if not exists trades jsonb not null default '[]'::jsonb,
  add column if not exists seller_name text,         -- nome do vendedor como aparece no Tenfront
  add column if not exists notes text,
  add column if not exists requested_by uuid references public.profiles(id);

-- O pedido pode ser feito por quem vê todas as vendas (dono/gerente) em nome de um vendedor.
alter table public.sale_requests alter column seller_id drop not null;

-- Cria o pedido e a tarefa do robô (aguardando aprovação). Uma chamada, uma transação.
create or replace function public.criar_pedido_venda(p jsonb)
returns public.sale_requests
language plpgsql security definer set search_path = public as $$
declare
  me public.employees := public.current_employee();
  st public.stores;
  sr public.sale_requests;
  j public.automation_jobs;
  itens jsonb := coalesce(p->'items', '[]'::jsonb);
  trocas jsonb := coalesce(p->'trades', '[]'::jsonb);
  pags jsonb := coalesce(p->'payment', '[]'::jsonb);
  total bigint; troca_total bigint; pago bigint; vendedor text;
begin
  if not public.tem_permissao('vendas.registrar') then raise exception 'sem permissao' using errcode = '42501'; end if;
  select * into st from public.stores where id = (p->>'store_id')::uuid and active;
  if not found or st.code = 'cd' then raise exception 'loja invalida'; end if;
  if coalesce(p->'customer'->>'documento', '') !~ '^\d{11}(\d{3})?$' then raise exception 'informe o CPF ou CNPJ do cliente (so numeros)'; end if;
  if jsonb_array_length(itens) = 0 then raise exception 'adicione pelo menos um produto'; end if;

  -- Vendedor: quem vê todas as vendas escolhe; os demais só lançam em nome próprio.
  if public.tem_permissao('vendas.ver_todas') then
    vendedor := nullif(trim(p->>'seller_name'), '');
  else
    if me.tenfront_seller_ref is null then raise exception 'seu cadastro nao esta vinculado ao vendedor do Tenfront'; end if;
    vendedor := coalesce(nullif(trim(p->>'seller_name'), ''), me.full_name);
  end if;
  if vendedor is null then raise exception 'escolha o vendedor'; end if;

  select coalesce(sum((x->>'valor_cents')::bigint - coalesce((x->>'desconto_cents')::bigint, 0)), 0) into total from jsonb_array_elements(itens) x;
  select coalesce(sum((x->>'proposta_cents')::bigint), 0) into troca_total from jsonb_array_elements(trocas) x;
  select coalesce(sum((x->>'valor_cents')::bigint), 0) into pago from jsonb_array_elements(pags) x;
  if pago <> greatest(total - troca_total, 0) then
    raise exception 'pagamentos (%), nao fecham com o saldo (%)', pago, greatest(total - troca_total, 0);
  end if;

  insert into public.sale_requests (seller_id, store_id, customer, items, trades, payment, total_cents, status, seller_name, notes, requested_by)
  values (me.id, st.id, p->'customer', itens, trocas, pags, total, 'enviada', vendedor, nullif(trim(p->>'notes'), ''), auth.uid())
  returning * into sr;

  insert into public.automation_jobs (job_type, status, idempotency_key, payload, requested_by, store_id)
  values ('lancar_venda_tenfront', 'aguardando_aprovacao', 'venda:' || sr.id,
    jsonb_build_object(
      'sale_request_id', sr.id, 'loja_codigo', st.code, 'loja_nome', st.name,
      'cliente', p->'customer', 'vendedor', vendedor,
      'intencao', case when jsonb_array_length(trocas) > 0 then 'upgrade' else 'comprar' end,
      'itens', itens, 'trocas', trocas, 'pagamentos', pags,
      'total_cents', total, 'troca_cents', troca_total, 'observacao', nullif(trim(p->>'notes'), '')),
    auth.uid(), st.id)
  returning * into j;

  update public.sale_requests set job_id = j.id where id = sr.id returning * into sr;
  insert into public.audit_logs (actor_id, action, target, operation_id, result)
  values (auth.uid(), 'sale_request.create', st.code, sr.id::text, 'aguardando_aprovacao');
  return sr;
end $$;
revoke execute on function public.criar_pedido_venda(jsonb) from public, anon;
grant execute on function public.criar_pedido_venda(jsonb) to authenticated;

-- Pedido acompanha a tarefa do robô.
create or replace function public.sync_sale_request_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.job_type = 'lancar_venda_tenfront' and new.status is distinct from old.status then
    update public.sale_requests
       set status = case new.status when 'concluida' then 'concluida' when 'falhou' then 'falhou' when 'cancelada' then 'cancelada' else status end,
           tenfront_sale_ref = coalesce(new.external_ref, tenfront_sale_ref)
     where job_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists t_jobs_sale_status on public.automation_jobs;
create trigger t_jobs_sale_status after update on public.automation_jobs for each row execute function public.sync_sale_request_status();

-- Robô no modo "preencher e parar": a verificação pode responder "aguardando"
-- (ninguém clicou em Gerar nota ainda). A tarefa continua em verificação e o
-- agente confere de novo em 2 minutos. Nunca repete a escrita.
create or replace function public.agent_report(p_agent_id uuid, p_job_id uuid, p_outcome text, p_summary text, p_external_ref text, p_log jsonb)
returns public.automation_jobs
language plpgsql security definer set search_path = public as $$
declare j public.automation_jobs; next_status public.job_status;
begin
  select * into j from public.automation_jobs where id = p_job_id and agent_id = p_agent_id for update;
  if not found then raise exception 'tarefa nao pertence a este agente'; end if;

  next_status := case p_outcome
    when 'sucesso' then 'aguardando_verificacao'
    when 'aguardando' then case when j.created_at > now() - interval '12 hours' then 'aguardando_verificacao' else 'resultado_incerto' end
    when 'verificado' then 'concluida'
    when 'incerto' then 'resultado_incerto'
    -- Verificação provou que não gravou. Só volta para a fila se a tarefa nunca chegou a preencher a tela
    -- de outro jeito; no modo parar, quem decide repetir é o gerente.
    when 'nao_encontrado' then case when j.attempts < j.max_attempts then 'na_fila' else 'falhou' end
    when 'falha' then case when j.attempts < j.max_attempts then 'na_fila' else 'falhou' end
  end;
  if next_status is null then raise exception 'outcome invalido: %', p_outcome; end if;

  update public.automation_jobs
     set status = next_status, result_summary = p_summary, external_ref = coalesce(p_external_ref, external_ref),
         locked_until = null,
         run_after = case when next_status = 'na_fila' then now() + make_interval(secs => 60 * attempts)
                          when p_outcome = 'aguardando' then now() + interval '2 minutes' else run_after end
   where id = j.id returning * into j;

  update public.automation_attempts set finished_at = now(),
         outcome = case when p_outcome in ('sucesso','verificado') then 'sucesso' when p_outcome in ('incerto','aguardando') then 'incerto' else 'falha' end,
         log = p_log, error = case when p_outcome in ('falha','nao_encontrado','incerto') then p_summary end
   where id = (select max(id) from public.automation_attempts where job_id = j.id);

  if p_outcome <> 'aguardando' then
    insert into public.audit_logs (agent_id, action, source_system, target_system, target, operation_id, result)
    values (p_agent_id, 'automation_job.report', 'flash_connect_agent', 'tenfront', j.job_type, j.id::text, next_status::text);
  end if;

  if next_status in ('concluida','falhou','resultado_incerto') and j.requested_by is not null then
    insert into public.notifications (profile_id, kind, title, body)
    values (j.requested_by, 'automacao',
      case next_status when 'concluida' then 'Venda confirmada no Tenfront' when 'falhou' then 'Falha ao lançar venda' else 'Venda precisa de conferência' end,
      p_summary);
  end if;
  return j;
end $$;
revoke execute on function public.agent_report(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;

