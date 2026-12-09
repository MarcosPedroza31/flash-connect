-- Funções usadas SOMENTE pela Edge Function agent-gateway (service role).
-- O Mac Mini nunca acessa o banco diretamente.

-- Pega a próxima tarefa que o agente sabe executar, com trava (sem duas execuções simultâneas).
create or replace function public.agent_claim_job(p_agent_id uuid, p_lock_seconds integer default 300)
returns public.automation_jobs
language plpgsql security definer set search_path = public as $$
declare a public.automation_agents; j public.automation_jobs;
begin
  select * into a from public.automation_agents where id = p_agent_id;
  if not found or a.paused then return null; end if;

  select * into j from public.automation_jobs
  where job_type = any (a.capabilities)
    and run_after <= now()
    and (locked_until is null or locked_until < now())
    and (
      status = 'na_fila'
      -- verificação: só CONFERE no sistema externo, nunca repete a escrita
      or status = 'aguardando_verificacao'
    )
  order by priority, created_at
  limit 1
  for update skip locked;

  if not found then return null; end if;

  update public.automation_jobs
     set status = case when j.status = 'na_fila' then 'em_execucao'::public.job_status else j.status end,
         agent_id = p_agent_id,
         attempts = attempts + case when j.status = 'na_fila' then 1 else 0 end,
         locked_until = now() + make_interval(secs => p_lock_seconds)
   where id = j.id
  returning * into j;

  insert into public.automation_attempts (job_id, agent_id) values (j.id, p_agent_id);
  return j;
end $$;

-- Registra o resultado informado pelo agente.
-- outcome: 'sucesso' (escrita feita, ainda precisa verificar), 'verificado' (conferido no sistema externo),
--          'nao_encontrado' (verificação provou que a escrita NÃO aconteceu), 'falha' (falhou antes de escrever),
--          'incerto' (não sabe se escreveu).
create or replace function public.agent_report(p_agent_id uuid, p_job_id uuid, p_outcome text, p_summary text, p_external_ref text, p_log jsonb)
returns public.automation_jobs
language plpgsql security definer set search_path = public as $$
declare j public.automation_jobs; next_status public.job_status;
begin
  select * into j from public.automation_jobs where id = p_job_id and agent_id = p_agent_id for update;
  if not found then raise exception 'tarefa nao pertence a este agente'; end if;

  next_status := case p_outcome
    when 'sucesso' then 'aguardando_verificacao'
    when 'verificado' then 'concluida'
    when 'incerto' then 'resultado_incerto'
    when 'nao_encontrado' then case when j.attempts < j.max_attempts then 'na_fila' else 'falhou' end
    when 'falha' then case when j.attempts < j.max_attempts then 'na_fila' else 'falhou' end
  end;
  if next_status is null then raise exception 'outcome invalido: %', p_outcome; end if;

  update public.automation_jobs
     set status = next_status, result_summary = p_summary, external_ref = coalesce(p_external_ref, external_ref),
         locked_until = null,
         run_after = case when next_status = 'na_fila' then now() + make_interval(secs => 60 * attempts) else run_after end
   where id = j.id returning * into j;

  update public.automation_attempts set finished_at = now(),
         outcome = case when p_outcome in ('sucesso','verificado') then 'sucesso' when p_outcome = 'incerto' then 'incerto' else 'falha' end,
         log = p_log, error = case when p_outcome in ('falha','nao_encontrado','incerto') then p_summary end
   where id = (select max(id) from public.automation_attempts where job_id = j.id);

  insert into public.audit_logs (agent_id, action, source_system, target_system, target, operation_id, result)
  values (p_agent_id, 'automation_job.report', 'flash_connect_agent', 'tenfront', j.job_type, j.id::text, next_status::text);

  if next_status in ('concluida','falhou','resultado_incerto') and j.requested_by is not null then
    insert into public.notifications (profile_id, kind, title, body)
    values (j.requested_by, 'automacao',
      case next_status when 'concluida' then 'Venda confirmada no Tenfront' when 'falhou' then 'Falha ao lançar venda' else 'Venda precisa de conferência' end,
      p_summary);
  end if;
  return j;
end $$;

create or replace function public.agent_heartbeat(p_agent_id uuid, p_version text)
returns public.automation_agents
language sql security definer set search_path = public as $$
  update public.automation_agents set last_heartbeat_at = now(), version = p_version where id = p_agent_id returning *
$$;

revoke execute on function public.agent_claim_job(uuid, integer), public.agent_report(uuid, uuid, text, text, text, jsonb), public.agent_heartbeat(uuid, text) from public, anon, authenticated;
