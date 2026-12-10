-- Valor de cada avaria por modelo (como na tabela "Upgrade" do Simulador Móbile).
-- Dados copiados do Simulador Móbile (Alves Pereira) em 10/12/2026 pelo app:
-- 97 modelos, 16 avarias e as máquinas "Crédito - Outras bandeiras" e
-- "Máquina acessórios sem juros".
alter table public.trade_in_prices add column if not exists damages jsonb not null default '{}'::jsonb;
comment on column public.trade_in_prices.damages is 'Desconto de cada avaria neste modelo, em R$: {"Tela": 900, ...}. Sem valor = usa o padrão da avaria.';
