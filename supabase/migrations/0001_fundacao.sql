-- Flash Connect · Fase 1 · Fundação
-- Organização, lojas, pessoas, cargos e permissões, feature flags, integrações,
-- fila de automação (Mac Mini), aprovações, notificações e auditoria.
-- Regras: permissões aplicadas no banco (RLS); auditoria só aceita inserção;
-- fila com idempotência para nunca lançar a mesma venda duas vezes.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Organização e lojas
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  cnpj text,
  created_at timestamptz not null default now()
);

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  code text not null,
  city text,
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (organization_id, code)
);

-- ---------------------------------------------------------------------------
-- Cargos e permissões
-- ---------------------------------------------------------------------------
create table public.permissions (
  code text primary key,
  description text not null
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  key text not null,
  name text not null,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organization_id, key)
);

create table public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  primary key (role_id, permission_code)
);

-- Perfil = conta de acesso (1:1 com auth.users). Funcionário = vínculo de trabalho.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  full_name text not null,
  email text not null,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  profile_id uuid unique references public.profiles(id) on delete set null,
  role_id uuid not null references public.roles(id) on delete restrict,
  store_id uuid references public.stores(id) on delete set null,
  full_name text not null,
  cpf text,
  active boolean not null default true,
  discount_limit numeric(5,4) not null default 0 check (discount_limit between 0 and 1),
  tenfront_seller_ref text,           -- identificador do vendedor no Tenfront
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.employees (store_id);
create index on public.employees (role_id);

-- Exceções por pessoa: conceder (granted=true) ou negar (granted=false) uma permissão.
create table public.user_permissions (
  employee_id uuid not null references public.employees(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  granted boolean not null,
  primary key (employee_id, permission_code)
);

-- ---------------------------------------------------------------------------
-- Funções de permissão (usadas em todas as políticas e nas Edge Functions)
-- ---------------------------------------------------------------------------
create or replace function public.current_employee()
returns public.employees
language sql stable security definer set search_path = public as $$
  select e.* from public.employees e
  where e.profile_id = auth.uid() and e.active
  limit 1
$$;

create or replace function public.current_org_id()
returns uuid
language sql stable security definer set search_path = public as $$
  select organization_id from public.profiles where id = auth.uid()
$$;

create or replace function public.tem_permissao(p_code text)
returns boolean
language sql stable security definer set search_path = public as $$
  with me as (select * from public.current_employee())
  select coalesce(
    (select up.granted from public.user_permissions up, me where up.employee_id = me.id and up.permission_code = p_code),
    exists (select 1 from public.role_permissions rp, me where rp.role_id = me.role_id and rp.permission_code = p_code),
    false
  )
$$;

create or replace function public.minhas_permissoes()
returns table (code text)
language sql stable security definer set search_path = public as $$
  select p.code from public.permissions p where public.tem_permissao(p.code)
$$;

create or replace function public.meu_perfil()
returns table (id uuid, full_name text, email text, role_key text, role_name text, store_name text)
language sql stable security definer set search_path = public as $$
  select pr.id, coalesce(e.full_name, pr.full_name), pr.email, r.key, r.name, s.name
  from public.profiles pr
  left join public.employees e on e.profile_id = pr.id and e.active
  left join public.roles r on r.id = e.role_id
  left join public.stores s on s.id = e.store_id
  where pr.id = auth.uid()
$$;

revoke execute on function public.current_employee() from public, anon;
revoke execute on function public.current_org_id() from public, anon;
revoke execute on function public.tem_permissao(text) from public, anon;
revoke execute on function public.minhas_permissoes() from public, anon;
revoke execute on function public.meu_perfil() from public, anon;
grant execute on function public.tem_permissao(text), public.minhas_permissoes(), public.meu_perfil(), public.current_org_id(), public.current_employee() to authenticated;

-- ---------------------------------------------------------------------------
-- Configurações e feature flags
-- ---------------------------------------------------------------------------
create table public.app_settings (
  key text primary key,
  value jsonb not null,
  version integer not null default 1,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

create table public.feature_flags (
  key text primary key,
  enabled boolean not null default false,
  description text,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Integrações (status real; credenciais NUNCA aqui: ficam nos segredos das
-- Edge Functions ou no Keychain do Mac Mini)
-- ---------------------------------------------------------------------------
create table public.integrations (
  key text primary key,
  name text not null,
  status text not null default 'nao_configurado' check (status in ('nao_configurado','configurado','ok','erro')),
  config jsonb not null default '{}'::jsonb,   -- parâmetros não sensíveis (horários, URLs públicas)
  last_check_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);

create table public.external_id_mappings (
  id bigint generated always as identity primary key,
  entity text not null,              -- ex.: 'product', 'customer', 'employee', 'sale'
  internal_id text not null,
  system text not null references public.integrations(key),
  external_id text not null,
  created_at timestamptz not null default now(),
  unique (entity, system, external_id),
  unique (entity, internal_id, system)
);

create table public.sync_runs (
  id bigint generated always as identity primary key,
  integration_key text not null references public.integrations(key),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'em_execucao' check (status in ('em_execucao','concluida','falhou')),
  items integer,
  error text
);
create index on public.sync_runs (integration_key, started_at desc);

-- ---------------------------------------------------------------------------
-- Fila de automação (Mac Mini)
-- ---------------------------------------------------------------------------
create table public.automation_agents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  token_hash text not null unique,   -- sha256 do token do agente; o token só existe no Keychain
  version text,
  capabilities text[] not null default '{}',
  paused boolean not null default false,
  last_heartbeat_at timestamptz,
  created_at timestamptz not null default now()
);

create type public.job_status as enum (
  'pendente','na_fila','em_execucao','aguardando_aprovacao','aguardando_verificacao',
  'concluida','falhou','cancelada','resultado_incerto'
);

create table public.automation_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null,                         -- ex.: lancar_venda_tenfront, sincronizar_facilist
  status public.job_status not null default 'pendente',
  priority smallint not null default 5 check (priority between 1 and 9),
  idempotency_key text not null unique,           -- impede tarefa duplicada (ex.: 'venda:<sale_request_id>')
  payload jsonb not null default '{}'::jsonb,
  requested_by uuid references public.profiles(id),
  store_id uuid references public.stores(id),
  agent_id uuid references public.automation_agents(id),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  locked_until timestamptz,
  result jsonb,
  result_summary text,
  external_ref text,                              -- ex.: número da venda no Tenfront após verificada
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.automation_jobs (status, priority, run_after);
create index on public.automation_jobs (requested_by, created_at desc);

create table public.automation_attempts (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.automation_jobs(id) on delete cascade,
  agent_id uuid references public.automation_agents(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text check (outcome in ('sucesso','falha','incerto')),
  log jsonb,
  error text
);
create index on public.automation_attempts (job_id);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  subject_type text not null,              -- 'automation_job', 'desconto', 'ajuste_estoque', 'compra'...
  subject_id text not null,
  reason text,
  status text not null default 'pendente' check (status in ('pendente','aprovada','recusada')),
  requested_by uuid references public.profiles(id),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- Pedido de venda feito no app; vira uma tarefa na fila. A venda só é "concluída"
-- depois que o agente confere o lançamento no Tenfront.
create table public.sale_requests (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.employees(id),
  store_id uuid not null references public.stores(id),
  customer jsonb,
  items jsonb not null,
  payment jsonb,
  discount_pct numeric(5,4) not null default 0,
  total_cents bigint not null check (total_cents >= 0),
  status text not null default 'rascunho' check (status in ('rascunho','enviada','concluida','falhou','cancelada')),
  job_id uuid references public.automation_jobs(id),
  tenfront_sale_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notificações e auditoria
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (profile_id, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid references public.profiles(id),
  agent_id uuid references public.automation_agents(id),
  action text not null,
  source_system text,
  target_system text,
  target text,
  operation_id text,
  before jsonb,
  after jsonb,
  result text,
  error text
);
create index on public.audit_logs (created_at desc);

-- Auditoria só aceita inserção.
create or replace function public.audit_immutable() returns trigger
language plpgsql as $$ begin raise exception 'audit_logs é somente inserção'; end $$;
create trigger audit_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_immutable();

create or replace function public.audit(p_action text, p_target text, p_before jsonb, p_after jsonb, p_result text)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (actor_id, action, target, before, after, result)
  values (auth.uid(), p_action, p_target, p_before, p_after, p_result)
$$;
revoke execute on function public.audit(text, text, jsonb, jsonb, text) from public, anon, authenticated;

-- updated_at automático
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger t_profiles before update on public.profiles for each row execute function public.touch_updated_at();
create trigger t_employees before update on public.employees for each row execute function public.touch_updated_at();
create trigger t_jobs before update on public.automation_jobs for each row execute function public.touch_updated_at();
create trigger t_sale_requests before update on public.sale_requests for each row execute function public.touch_updated_at();

-- Alterações em flags e configurações vão para a auditoria.
create or replace function public.audit_config_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_logs (actor_id, action, target, before, after, result)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op), coalesce(new.key, old.key),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end, 'ok');
  return coalesce(new, old);
end $$;
create trigger a_flags after insert or update or delete on public.feature_flags for each row execute function public.audit_config_change();
create trigger a_settings after insert or update or delete on public.app_settings for each row execute function public.audit_config_change();

-- ---------------------------------------------------------------------------
-- Ações sobre a fila (o app chama; o banco valida permissão e estado)
-- ---------------------------------------------------------------------------
create or replace function public.automation_job_action(p_job_id uuid, p_action text)
returns public.automation_jobs
language plpgsql security definer set search_path = public as $$
declare j public.automation_jobs;
begin
  if not public.tem_permissao('automacao.aprovar') then
    raise exception 'sem permissao' using errcode = '42501';
  end if;
  select * into j from public.automation_jobs where id = p_job_id for update;
  if not found then raise exception 'tarefa inexistente'; end if;

  if p_action = 'aprovar' and j.status = 'aguardando_aprovacao' then
    update public.automation_jobs set status = 'na_fila' where id = j.id returning * into j;
  elsif p_action = 'cancelar' and j.status in ('pendente','na_fila','aguardando_aprovacao') then
    update public.automation_jobs set status = 'cancelada' where id = j.id returning * into j;
  elsif p_action = 'verificar' and j.status = 'resultado_incerto' then
    -- Nunca repete a escrita: pede ao agente que CONFIRA no Tenfront se a venda já existe.
    update public.automation_jobs set status = 'aguardando_verificacao', run_after = now() where id = j.id returning * into j;
  else
    raise exception 'acao % invalida para o estado %', p_action, j.status;
  end if;

  insert into public.audit_logs (actor_id, action, target, operation_id, result)
  values (auth.uid(), 'automation_job.' || p_action, j.job_type, j.id::text, j.status::text);
  return j;
end $$;

create or replace function public.automation_set_paused(p_paused boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('automacao.aprovar') then
    raise exception 'sem permissao' using errcode = '42501';
  end if;
  update public.automation_agents set paused = p_paused;
  insert into public.audit_logs (actor_id, action, result) values (auth.uid(), case when p_paused then 'automation.pause' else 'automation.resume' end, 'ok');
end $$;

revoke execute on function public.automation_job_action(uuid, text), public.automation_set_paused(boolean) from public, anon;
grant execute on function public.automation_job_action(uuid, text), public.automation_set_paused(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Visões para a interface (respeitam o RLS das tabelas de base)
-- ---------------------------------------------------------------------------
create view public.v_employees with (security_invoker = true) as
  select e.id, e.full_name as nome, coalesce(p.email, '') as email, r.key as role_key, r.name as role_name,
         s.name as store_name, e.active, e.discount_limit
  from public.employees e
  join public.roles r on r.id = e.role_id
  left join public.profiles p on p.id = e.profile_id
  left join public.stores s on s.id = e.store_id;

create view public.v_automation_jobs with (security_invoker = true) as
  select j.*, p.full_name as requested_by_name
  from public.automation_jobs j left join public.profiles p on p.id = j.requested_by;

create view public.v_audit_logs with (security_invoker = true) as
  select a.id, a.created_at, p.full_name as actor_name, a.action, a.target, a.result
  from public.audit_logs a left join public.profiles p on p.id = a.actor_id;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.stores enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.profiles enable row level security;
alter table public.employees enable row level security;
alter table public.user_permissions enable row level security;
alter table public.app_settings enable row level security;
alter table public.feature_flags enable row level security;
alter table public.integrations enable row level security;
alter table public.external_id_mappings enable row level security;
alter table public.sync_runs enable row level security;
alter table public.automation_agents enable row level security;
alter table public.automation_jobs enable row level security;
alter table public.automation_attempts enable row level security;
alter table public.approvals enable row level security;
alter table public.sale_requests enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- Leitura básica para quem é da organização
create policy org_read on public.organizations for select to authenticated using (id = public.current_org_id());
create policy stores_read on public.stores for select to authenticated using (organization_id = public.current_org_id());
create policy stores_write on public.stores for all to authenticated
  using (public.tem_permissao('admin.configurar')) with check (public.tem_permissao('admin.configurar'));
create policy perms_read on public.permissions for select to authenticated using (true);
create policy roles_read on public.roles for select to authenticated using (organization_id = public.current_org_id());
create policy roles_write on public.roles for all to authenticated
  using (public.tem_permissao('equipe.gerir')) with check (public.tem_permissao('equipe.gerir'));
create policy role_perms_read on public.role_permissions for select to authenticated using (true);
create policy role_perms_write on public.role_permissions for all to authenticated
  using (public.tem_permissao('equipe.gerir')) with check (public.tem_permissao('equipe.gerir'));

create policy profiles_self on public.profiles for select to authenticated
  using (id = auth.uid() or public.tem_permissao('equipe.gerir'));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy employees_read on public.employees for select to authenticated
  using (profile_id = auth.uid() or public.tem_permissao('equipe.gerir') or public.tem_permissao('vendas.ver_todas'));
create policy employees_write on public.employees for all to authenticated
  using (public.tem_permissao('equipe.gerir')) with check (public.tem_permissao('equipe.gerir'));
create policy user_perms_rw on public.user_permissions for all to authenticated
  using (public.tem_permissao('equipe.gerir')) with check (public.tem_permissao('equipe.gerir'));

create policy settings_read on public.app_settings for select to authenticated using (true);
create policy settings_write on public.app_settings for all to authenticated
  using (public.tem_permissao('admin.configurar')) with check (public.tem_permissao('admin.configurar'));
create policy flags_read on public.feature_flags for select to authenticated using (true);
create policy flags_write on public.feature_flags for all to authenticated
  using (public.tem_permissao('admin.configurar')) with check (public.tem_permissao('admin.configurar'));

create policy integ_read on public.integrations for select to authenticated using (public.tem_permissao('integracoes.gerir') or public.tem_permissao('automacao.ver'));
create policy integ_write on public.integrations for update to authenticated
  using (public.tem_permissao('integracoes.gerir')) with check (public.tem_permissao('integracoes.gerir'));
create policy map_read on public.external_id_mappings for select to authenticated using (public.tem_permissao('integracoes.gerir'));
create policy sync_read on public.sync_runs for select to authenticated using (public.tem_permissao('integracoes.gerir') or public.tem_permissao('automacao.ver'));

-- O agente NÃO usa estas políticas: ele fala com a Edge Function `agent-gateway`,
-- que valida o token do agente e usa a service role no servidor.
create policy agents_read on public.automation_agents for select to authenticated using (public.tem_permissao('automacao.ver'));
create policy jobs_read on public.automation_jobs for select to authenticated
  using (requested_by = auth.uid() or public.tem_permissao('automacao.ver'));
create policy attempts_read on public.automation_attempts for select to authenticated using (public.tem_permissao('automacao.ver'));
create policy approvals_read on public.approvals for select to authenticated
  using (requested_by = auth.uid() or public.tem_permissao('automacao.aprovar') or public.tem_permissao('descontos.aprovar'));

create policy sale_req_read on public.sale_requests for select to authenticated
  using (seller_id = (public.current_employee()).id or public.tem_permissao('vendas.ver_todas'));
create policy sale_req_insert on public.sale_requests for insert to authenticated
  with check (public.tem_permissao('vendas.registrar') and seller_id = (public.current_employee()).id);

create policy notif_own on public.notifications for select to authenticated using (profile_id = auth.uid());
create policy notif_mark_read on public.notifications for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

create policy audit_read on public.audit_logs for select to authenticated using (public.tem_permissao('auditoria.ver'));
-- Sem política de insert para usuários: só funções security definer gravam auditoria.

-- ---------------------------------------------------------------------------
-- Realtime para a fila
-- ---------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.automation_jobs;
  end if;
end $$;
