-- Simulações salvas: o vendedor grava, reabre, manda para o cliente e vira venda.
-- Cada um vê as próprias; quem tem vendas.ver_todas (proprietário e gerente) vê todas.
create table public.simulations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  store_id uuid not null references public.stores(id),
  created_by uuid not null references public.profiles(id),
  seller_name text not null,
  customer_name text not null check (length(trim(customer_name)) between 1 and 120),
  customer_phone text check (customer_phone ~ '^\d{10,11}$'), -- DDD + número, sem o 55
  form jsonb not null,   -- campos do simulador, para reabrir
  quote jsonb not null,  -- o que o cliente vê (sem comissão, taxas nem limites internos)
  sale_request_id uuid references public.sale_requests(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.simulations (created_by, updated_at desc);
create index on public.simulations (organization_id, updated_at desc);

-- Dono, organização e vendedor vêm do login, não do que a tela manda, e não mudam depois.
create or replace function public.simulations_carimbo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.organization_id := public.current_org_id();
    new.seller_name := (select full_name from public.meu_perfil());
    new.sale_request_id := null;
    new.created_at := now();
  else
    new.id := old.id;
    new.created_by := old.created_by;
    new.organization_id := old.organization_id;
    new.seller_name := old.seller_name;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.simulations_carimbo() from public, anon, authenticated;
create trigger t_simulations before insert or update on public.simulations
  for each row execute function public.simulations_carimbo();

alter table public.simulations enable row level security;
create policy sim_read on public.simulations for select to authenticated
  using (organization_id = public.current_org_id() and (created_by = auth.uid() or public.tem_permissao('vendas.ver_todas')));
create policy sim_insert on public.simulations for insert to authenticated
  with check (created_by = auth.uid() and public.tem_permissao('vendas.registrar') and public.loja_da_minha_org(store_id));
create policy sim_update on public.simulations for update to authenticated
  using (organization_id = public.current_org_id() and public.tem_permissao('vendas.registrar')
         and (created_by = auth.uid() or public.tem_permissao('vendas.ver_todas')))
  with check (organization_id = public.current_org_id() and public.loja_da_minha_org(store_id));

revoke all on public.simulations from anon, authenticated;
grant select, insert, update on public.simulations to authenticated;
