-- Flash Connect · Notificações push no celular (Web Push no PWA instalado)
-- Cada aparelho que ativa as notificações vira uma inscrição. A função `notificar`
-- roda a cada 5 minutos (pg_cron + pg_net), olha Tenfront e Pedroza Gestão e manda
-- o push. `push_events` guarda o que já foi avisado, para nunca repetir.

create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  -- tipos: vendas, resumo_vendas, caixa, contas (pagar/receber do dia)
  -- lojas: códigos (jeq, alv, ipi, cd); vazio = todas
  prefs jsonb not null default '{"tipos":["vendas","resumo_vendas","caixa","contas"],"lojas":[]}'::jsonb,
  failures integer not null default 0,
  last_ok_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_profile on public.push_subscriptions (profile_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

create table if not exists public.push_events (
  key text primary key,
  created_at timestamptz not null default now()
);
alter table public.push_events enable row level security; -- só a service role escreve

-- Limpeza: eventos com mais de 60 dias.
create or replace function public.push_events_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.push_events where created_at < now() - interval '60 days'
$$;
revoke execute on function public.push_events_cleanup() from public, anon, authenticated;

-- Segredos da função `notificar`, guardados no Vault (fora do código):
-- notificar_cron_secret, vapid_public_key, vapid_private_key, pedroza_notif_key.
create or replace function public.notificar_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb) from vault.decrypted_secrets
  where name in ('notificar_cron_secret', 'vapid_public_key', 'vapid_private_key', 'pedroza_notif_key')
$$;
revoke execute on function public.notificar_config() from public, anon, authenticated;
grant execute on function public.notificar_config() to service_role;

-- Agendamento: a cada 5 minutos. O segredo fica no Vault (nome notificar_cron_secret)
-- e a função compara com o mesmo valor.
select cron.unschedule(jobid) from cron.job where jobname in ('notificar', 'push-events-cleanup');
select cron.schedule('notificar', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://xnbgkumjchlieyhazlyz.supabase.co/functions/v1/notificar',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'notificar_cron_secret')),
    body := '{"acao":"tick"}'::jsonb,
    timeout_milliseconds := 60000)
$$);
select cron.schedule('push-events-cleanup', '17 4 * * *', $$ select public.push_events_cleanup() $$);
