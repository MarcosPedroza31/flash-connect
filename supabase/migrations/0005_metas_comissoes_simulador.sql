-- Metas, comissões, taxas de cartão e tabela de troca (regras que antes ficavam
-- no Simulador Móbile). Leitura para quem é da organização; escrita só com
-- metas.gerir / comissoes.gerir. Valores em reais (numeric), percentuais em %.

-- Liga cada loja à chave do Tenfront (TENFRONT_KEY_<CODIGO>) e cadastra o CD.
insert into public.stores (organization_id, name, code, city)
select o.id, 'Depósito (CD)', 'cd', 'Jequié' from public.organizations o
where o.name = 'Flashop'
on conflict (organization_id, code) do nothing;

-- Níveis da meta gamificada: % da meta gold.
create table public.goal_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  bronze_pct numeric(6,2) not null default 80,
  prata_pct numeric(6,2) not null default 90,
  diamante_pct numeric(6,2) not null default 120,
  garantia_metade boolean not null default true, -- metade do bônus gold se atingir 50% até o meio do mês
  updated_at timestamptz not null default now()
);
insert into public.goal_settings (organization_id) select id from public.organizations on conflict do nothing;

-- Meta gold do mês por loja e categoria.
create table public.store_goals (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  category text not null check (category in ('aparelhos','acessorios','servicos')),
  target_qty integer not null default 0 check (target_qty >= 0),
  target_revenue numeric(12,2) not null default 0 check (target_revenue >= 0),
  working_days integer check (working_days between 0 and 31),
  updated_at timestamptz not null default now(),
  unique (store_id, month, category)
);

-- Meta individual (opcional; sem ela, divide-se a meta da loja pelos participantes).
create table public.seller_goals (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  category text not null check (category in ('aparelhos','acessorios','servicos')),
  target_qty integer not null default 0 check (target_qty >= 0),
  target_revenue numeric(12,2) not null default 0 check (target_revenue >= 0),
  updated_at timestamptz not null default now(),
  unique (employee_id, month, category)
);
alter table public.employees add column if not exists participa_metas boolean not null default true;

-- Bônus por nível (pago só o maior nível atingido no mês).
create table public.goal_bonuses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  category text not null check (category in ('aparelhos','acessorios','servicos')),
  level text not null check (level in ('bronze','prata','gold','diamante')),
  kind text not null default 'fixo' check (kind in ('fixo','pct')),
  value numeric(12,2) not null default 0 check (value >= 0),
  unique (store_id, category, level)
);

-- Regras de comissão por loja.
create table public.commission_rules (
  store_id uuid primary key references public.stores(id) on delete cascade,
  venda_celular_pct numeric(6,2) not null default 0,
  compra_usado_pct numeric(6,2) not null default 0,     -- sobre o valor economizado abaixo do máximo da troca
  venda_acessorio_pct numeric(6,2) not null default 0,
  manutencao_pct numeric(6,2) not null default 0,
  desconto_max_vista_pct numeric(6,2) not null default 0,
  bonus_salvo_vista_pct numeric(6,2) not null default 0, -- % do desconto que o vendedor deixou de dar
  bonus_salvo_cartao_pct numeric(6,2) not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.commission_rules (store_id) select id from public.stores on conflict do nothing;

-- Taxas de cartão: taxa real do banco x taxa usada com o cliente.
create table public.card_fee_tables (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  active boolean not null default true,
  unique (organization_id, name)
);
create table public.card_fees (
  table_id uuid not null references public.card_fee_tables(id) on delete cascade,
  installments integer not null check (installments between 1 and 24),
  bank_rate numeric(6,2) not null check (bank_rate >= 0),
  client_rate numeric(6,2) not null check (client_rate >= 0),
  max_discount numeric(6,2) check (max_discount >= 0), -- desconto máximo no valor final (%); vazio = diferença entre as taxas
  primary key (table_id, installments)
);

-- Tabela de troca: quanto a loja paga no aparelho do cliente.
create table public.trade_in_prices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  brand text not null,
  model text not null,
  storage text not null default '',
  min_value numeric(12,2) not null check (min_value >= 0),
  max_value numeric(12,2) not null check (max_value >= min_value),
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (organization_id, brand, model, storage)
);
create table public.trade_in_damages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  kind text not null default 'fixo' check (kind in ('fixo','pct')),
  value numeric(12,2) not null default 0 check (value >= 0),
  active boolean not null default true,
  unique (organization_id, name)
);

-- RLS
alter table public.goal_settings enable row level security;
alter table public.store_goals enable row level security;
alter table public.seller_goals enable row level security;
alter table public.goal_bonuses enable row level security;
alter table public.commission_rules enable row level security;
alter table public.card_fee_tables enable row level security;
alter table public.card_fees enable row level security;
alter table public.trade_in_prices enable row level security;
alter table public.trade_in_damages enable row level security;

create or replace function public.loja_da_minha_org(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stores s where s.id = p_store and s.organization_id = public.current_org_id())
$$;
grant execute on function public.loja_da_minha_org(uuid) to authenticated;

create policy gs_read on public.goal_settings for select to authenticated using (organization_id = public.current_org_id());
create policy gs_write on public.goal_settings for all to authenticated
  using (organization_id = public.current_org_id() and public.tem_permissao('metas.gerir'))
  with check (organization_id = public.current_org_id() and public.tem_permissao('metas.gerir'));

create policy sg_read on public.store_goals for select to authenticated using (public.loja_da_minha_org(store_id));
create policy sg_write on public.store_goals for all to authenticated
  using (public.loja_da_minha_org(store_id) and public.tem_permissao('metas.gerir'))
  with check (public.loja_da_minha_org(store_id) and public.tem_permissao('metas.gerir'));

create policy slg_read on public.seller_goals for select to authenticated
  using (employee_id = (public.current_employee()).id or public.tem_permissao('metas.gerir') or public.tem_permissao('vendas.ver_todas'));
create policy slg_write on public.seller_goals for all to authenticated
  using (public.tem_permissao('metas.gerir')) with check (public.tem_permissao('metas.gerir'));

create policy gb_read on public.goal_bonuses for select to authenticated using (public.loja_da_minha_org(store_id));
create policy gb_write on public.goal_bonuses for all to authenticated
  using (public.loja_da_minha_org(store_id) and public.tem_permissao('metas.gerir'))
  with check (public.loja_da_minha_org(store_id) and public.tem_permissao('metas.gerir'));

create policy cr_read on public.commission_rules for select to authenticated using (public.loja_da_minha_org(store_id));
create policy cr_write on public.commission_rules for all to authenticated
  using (public.loja_da_minha_org(store_id) and public.tem_permissao('comissoes.gerir'))
  with check (public.loja_da_minha_org(store_id) and public.tem_permissao('comissoes.gerir'));

create policy cft_read on public.card_fee_tables for select to authenticated using (organization_id = public.current_org_id());
create policy cft_write on public.card_fee_tables for all to authenticated
  using (organization_id = public.current_org_id() and public.tem_permissao('comissoes.gerir'))
  with check (organization_id = public.current_org_id() and public.tem_permissao('comissoes.gerir'));

create policy cf_read on public.card_fees for select to authenticated
  using (exists (select 1 from public.card_fee_tables t where t.id = table_id and t.organization_id = public.current_org_id()));
create policy cf_write on public.card_fees for all to authenticated
  using (public.tem_permissao('comissoes.gerir') and exists (select 1 from public.card_fee_tables t where t.id = table_id and t.organization_id = public.current_org_id()))
  with check (public.tem_permissao('comissoes.gerir') and exists (select 1 from public.card_fee_tables t where t.id = table_id and t.organization_id = public.current_org_id()));

create policy tip_read on public.trade_in_prices for select to authenticated using (organization_id = public.current_org_id());
create policy tip_write on public.trade_in_prices for all to authenticated
  using (organization_id = public.current_org_id() and public.tem_permissao('comissoes.gerir'))
  with check (organization_id = public.current_org_id() and public.tem_permissao('comissoes.gerir'));

create policy tid_read on public.trade_in_damages for select to authenticated using (organization_id = public.current_org_id());
create policy tid_write on public.trade_in_damages for all to authenticated
  using (organization_id = public.current_org_id() and public.tem_permissao('comissoes.gerir'))
  with check (organization_id = public.current_org_id() and public.tem_permissao('comissoes.gerir'));

-- Feature flags dos módulos novos.
insert into public.feature_flags (key, enabled, description) values ('simulador', false, 'Simulador de troca e venda')
on conflict (key) do nothing;

-- Valores iniciais copiados do Simulador Móbile (Alves Pereira) em 10/12/2026.
with t as (
  insert into public.card_fee_tables (organization_id, name)
  select id, 'Crédito - Visa & Master' from public.organizations where name = 'Flashop'
  on conflict (organization_id, name) do update set name = excluded.name
  returning id
)
insert into public.card_fees (table_id, installments, bank_rate, client_rate, max_discount)
select t.id, v.n, v.b, v.c, v.m from t, (values
  (1,3.14,5.45,2.31),
  (2,4.14,6.67,2.53),
  (3,4.69,7.37,2.68),
  (4,5.24,8.08,2.84),
  (5,5.79,8.8,3.01),
  (6,6.34,9.54,3.2),
  (7,6.62,10.49,3.87),
  (8,7.17,11.24,4.07),
  (9,7.72,12.01,4.29),
  (10,8.27,12.76,4.49),
  (11,8.82,13.34,4.52),
  (12,9.37,14.33,4.96),
  (13,9.92,15.13,5.21),
  (14,10.47,15.95,5.48),
  (15,11.02,16.71,5.69),
  (16,11.57,17.61,6.04),
  (17,12.12,18.46,6.34),
  (18,12.67,19.31,6.64),
  (19,13.22,20.0,6.0),
  (20,13.77,21.0,6.1),
  (21,14.32,21.8,7.0)
) as v(n, b, c, m)
on conflict do nothing;

update public.commission_rules cr set
  venda_celular_pct = 0.5, compra_usado_pct = 10, venda_acessorio_pct = 3, manutencao_pct = 0,
  desconto_max_vista_pct = 0, bonus_salvo_vista_pct = 20, bonus_salvo_cartao_pct = 20
from public.stores s where s.id = cr.store_id and s.code = 'alv';
