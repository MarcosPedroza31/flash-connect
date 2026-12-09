-- Catálogos fixos: permissões, conectores e feature flags. Sem dados de negócio.
insert into public.permissions (code, description) values
  ('dashboard.executivo','Ver dashboard executivo'),
  ('dashboard.vendedor','Ver dashboard do vendedor'),
  ('vendas.registrar','Registrar vendas'),
  ('vendas.ver_todas','Ver vendas de todos'),
  ('prevendas.registrar','Registrar pré-vendas'),
  ('estoque.consultar','Consultar estoque e preços'),
  ('estoque.conferir','Fazer conferência de estoque'),
  ('estoque.ajustar_aprovar','Aprovar ajustes de estoque'),
  ('scanner.usar','Usar scanner'),
  ('custos.ver','Ver custos e margens'),
  ('distribuicao.ver','Consultar distribuição'),
  ('compras.gerir','Gerir compras'),
  ('financeiro.ver','Ver financeiro'),
  ('cobrancas.gerir','Gerir cobranças'),
  ('crm.ver','Ver CRM e atendimento'),
  ('metas.ver_proprias','Ver metas próprias'),
  ('metas.gerir','Configurar metas'),
  ('comissoes.ver_proprias','Ver comissões próprias'),
  ('comissoes.gerir','Configurar e aprovar comissões'),
  ('ranking.ver','Ver ranking'),
  ('equipe.gerir','Gerir funcionários e permissões'),
  ('descontos.aprovar','Aprovar descontos'),
  ('integracoes.gerir','Gerir integrações'),
  ('automacao.ver','Ver central de automação'),
  ('automacao.aprovar','Aprovar e controlar automações'),
  ('relatorios.ver','Ver relatórios'),
  ('auditoria.ver','Ver auditoria'),
  ('admin.configurar','Configurar o Flash Connect'),
  ('ia.usar','Usar o Flash AI')
on conflict (code) do update set description = excluded.description;

insert into public.integrations (key, name) values
  ('tenfront','Tenfront'), ('deep_crm','Deep CRM'), ('pedroza_gestao','Pedroza Gestão'),
  ('facilist','Facilist'), ('simulador_mobile','Simulador Móbile'), ('mac_mini','Flash Connect Agent')
on conflict (key) do nothing;

insert into public.feature_flags (key, enabled, description) values
  ('dashboard', true, 'Módulo 1'), ('vendas', false, 'Módulo 2'), ('estoque', false, 'Módulo 3'),
  ('conferencia', false, 'Módulo 4'), ('scanner', false, 'Módulo 5'), ('reconhecimento', false, 'Módulo 6'),
  ('crm', false, 'Módulo 7'), ('financeiro', false, 'Módulo 8'), ('metas', false, 'Módulo 9'),
  ('comissoes', false, 'Módulo 10'), ('ranking', false, 'Módulo 11'), ('funcionarios', true, 'Módulo 12'),
  ('flash_ai', false, 'Módulo 13'), ('automacao', true, 'Módulo 14'), ('relatorios', false, 'Módulo 15'),
  ('notificacoes', true, 'Módulo 16'), ('auditoria', true, 'Módulo 17'), ('integracoes', true, 'Módulo 18'),
  ('cobrancas', false, 'Módulo 19'), ('distribuicao', false, 'Módulo 20'), ('prevendas', false, 'Módulo 21'),
  ('compras', false, 'Módulo 22')
on conflict (key) do nothing;

