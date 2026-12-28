-- Ligação com o RAIO CRM (funções crm-simulacao e crm-distribuicao).
-- Segredos no Vault: crm_url (https://<projeto do RAIO>.supabase.co) e crm_token,
-- o mesmo token gravado na integração Flash Connect do CRM.
create or replace function public.crm_config() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb) from vault.decrypted_secrets
  where name in ('crm_url', 'crm_token')
$$;
revoke execute on function public.crm_config() from public, anon, authenticated;
grant execute on function public.crm_config() to service_role;
