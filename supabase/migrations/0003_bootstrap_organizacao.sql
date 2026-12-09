-- Cria a organização Flashop e os cargos padrão com suas permissões.
-- O primeiro proprietário é vinculado manualmente (ver docs/implantacao.md).
do $$
declare org uuid; r uuid;
begin
  insert into public.organizations (name) values ('Flashop') returning id into org;

  insert into public.roles (organization_id, key, name, is_system) values (org, 'proprietario', 'Proprietário', true) returning id into r;
  insert into public.role_permissions select r, code from public.permissions;

  insert into public.roles (organization_id, key, name, is_system) values (org, 'gerente', 'Gerente', true) returning id into r;
  insert into public.role_permissions select r, unnest(array['dashboard.executivo','dashboard.vendedor','vendas.registrar','vendas.ver_todas','prevendas.registrar','estoque.consultar','estoque.conferir','scanner.usar','distribuicao.ver','crm.ver','metas.ver_proprias','metas.gerir','comissoes.ver_proprias','ranking.ver','descontos.aprovar','automacao.ver','relatorios.ver','ia.usar']);

  insert into public.roles (organization_id, key, name, is_system) values (org, 'vendedor', 'Vendedor', true) returning id into r;
  insert into public.role_permissions select r, unnest(array['dashboard.vendedor','vendas.registrar','prevendas.registrar','estoque.consultar','scanner.usar','distribuicao.ver','metas.ver_proprias','comissoes.ver_proprias','ranking.ver','ia.usar']);

  insert into public.roles (organization_id, key, name, is_system) values (org, 'financeiro', 'Financeiro', true) returning id into r;
  insert into public.role_permissions select r, unnest(array['dashboard.executivo','financeiro.ver','cobrancas.gerir','comissoes.gerir','relatorios.ver','custos.ver','ia.usar']);

  insert into public.roles (organization_id, key, name, is_system) values (org, 'estoquista', 'Estoquista', true) returning id into r;
  insert into public.role_permissions select r, unnest(array['estoque.consultar','estoque.conferir','scanner.usar','dashboard.vendedor']);

  insert into public.roles (organization_id, key, name, is_system) values (org, 'comprador', 'Comprador', true) returning id into r;
  insert into public.role_permissions select r, unnest(array['estoque.consultar','distribuicao.ver','compras.gerir','custos.ver','scanner.usar','relatorios.ver']);
end $$;
