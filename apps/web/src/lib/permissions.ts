// Catálogo de permissões. Fonte da verdade no banco: tabela `permissions` + `role_permissions`
// (supabase/migrations/0001_fundacao.sql). Este arquivo espelha os códigos para a interface;
// a interface só ESCONDE o que o usuário não pode ver: quem BLOQUEIA é o RLS e as Edge Functions.

export const PERMISSIONS = {
  'dashboard.executivo': 'Ver dashboard executivo',
  'dashboard.vendedor': 'Ver dashboard do vendedor',
  'vendas.registrar': 'Registrar vendas',
  'vendas.ver_todas': 'Ver vendas de todos',
  'prevendas.registrar': 'Registrar pré-vendas',
  'estoque.consultar': 'Consultar estoque e preços',
  'estoque.conferir': 'Fazer conferência de estoque',
  'estoque.ajustar_aprovar': 'Aprovar ajustes de estoque',
  'scanner.usar': 'Usar scanner',
  'custos.ver': 'Ver custos e margens',
  'distribuicao.ver': 'Consultar distribuição',
  'distribuicao.fornecedor': 'Ver o nome do fornecedor na distribuição',
  'compras.gerir': 'Gerir compras',
  'financeiro.ver': 'Ver financeiro',
  'cobrancas.gerir': 'Gerir cobranças',
  'crm.ver': 'Ver CRM e atendimento',
  'metas.ver_proprias': 'Ver metas próprias',
  'metas.gerir': 'Configurar metas',
  'comissoes.ver_proprias': 'Ver comissões próprias',
  'comissoes.gerir': 'Configurar e aprovar comissões',
  'ranking.ver': 'Ver ranking',
  'equipe.gerir': 'Gerir funcionários e permissões',
  'descontos.aprovar': 'Aprovar descontos',
  'integracoes.gerir': 'Gerir integrações',
  'automacao.ver': 'Ver central de automação',
  'automacao.aprovar': 'Aprovar e controlar automações',
  'relatorios.ver': 'Ver relatórios',
  'auditoria.ver': 'Ver auditoria',
  'admin.configurar': 'Configurar o Flash Connect',
  'ia.usar': 'Usar o Flash AI',
} as const

export type Permission = keyof typeof PERMISSIONS

const ALL = Object.keys(PERMISSIONS) as Permission[]

export type RoleKey = 'proprietario' | 'gerente' | 'vendedor' | 'financeiro' | 'estoquista' | 'comprador'

export const DEFAULT_ROLES: Record<RoleKey, { name: string; permissions: Permission[] }> = {
  proprietario: { name: 'Proprietário', permissions: ALL },
  gerente: {
    name: 'Gerente',
    permissions: [
      'dashboard.executivo', 'dashboard.vendedor', 'vendas.registrar', 'vendas.ver_todas', 'prevendas.registrar',
      'estoque.consultar', 'estoque.conferir', 'scanner.usar', 'distribuicao.ver', 'crm.ver', 'metas.ver_proprias',
      'metas.gerir', 'comissoes.ver_proprias', 'ranking.ver', 'descontos.aprovar', 'automacao.ver', 'relatorios.ver', 'ia.usar',
    ],
  },
  vendedor: {
    name: 'Vendedor',
    permissions: [
      'dashboard.vendedor', 'vendas.registrar', 'prevendas.registrar', 'estoque.consultar', 'scanner.usar',
      'distribuicao.ver', 'metas.ver_proprias', 'comissoes.ver_proprias', 'ranking.ver', 'ia.usar',
    ],
  },
  financeiro: {
    name: 'Financeiro',
    permissions: ['dashboard.executivo', 'financeiro.ver', 'cobrancas.gerir', 'comissoes.gerir', 'relatorios.ver', 'custos.ver', 'distribuicao.ver', 'ia.usar'],
  },
  estoquista: {
    name: 'Estoquista',
    permissions: ['estoque.consultar', 'estoque.conferir', 'scanner.usar', 'dashboard.vendedor', 'distribuicao.ver'],
  },
  comprador: {
    name: 'Comprador',
    permissions: ['estoque.consultar', 'distribuicao.ver', 'compras.gerir', 'custos.ver', 'scanner.usar', 'relatorios.ver'],
  },
}
