import {
  LayoutDashboard, ShoppingBag, Search, ClipboardCheck, ScanLine, Camera, MessagesSquare, Wallet, Target,
  Percent, Trophy, Users, Sparkles, Cpu, FileBarChart, Bell, ShieldCheck, Plug, HandCoins, Truck, PackagePlus,
  ShoppingCart, Calculator, Repeat, PackageCheck, type LucideIcon,
} from 'lucide-react'
import type { Permission } from '@/lib/permissions'

export type ModuleCategory = 'Visão geral' | 'Vendas' | 'Estoque' | 'Compras' | 'Financeiro' | 'Equipe' | 'Inteligência' | 'Sistema'

export type ModuleDef = {
  n: number
  id: string
  name: string
  path: string
  icon: LucideIcon
  category: ModuleCategory
  /** Permissão necessária para ver o módulo. */
  permission: Permission
  /** Fase do roadmap em que o módulo ganha funcionalidade real. */
  phase: number
  /** Chave de feature flag. Módulos com flag desligada mostram a tela "em breve". */
  flag: string
  summary: string
  /** Rótulo curto da barra inferior do celular. */
  short?: string
  /** Aparece na barra inferior do celular (máx. 4 + "Mais"). */
  mobile?: boolean
}

export const MODULES: ModuleDef[] = [
  { n: 1, id: 'dashboard', name: 'Dashboard', path: '/', icon: LayoutDashboard, category: 'Visão geral', permission: 'dashboard.vendedor', phase: 1, flag: 'dashboard', summary: 'Indicadores conforme o seu perfil.', mobile: true, short: 'Início' },
  { n: 2, id: 'vendas', name: 'Central de vendas', path: '/vendas', icon: ShoppingBag, category: 'Vendas', permission: 'vendas.registrar', phase: 2, flag: 'vendas', summary: 'Registrar vendas pelo celular; o Mac Mini lança no Tenfront.', mobile: true, short: 'Vendas' },
  { n: 23, id: 'simulador', name: 'Simulador', path: '/simulador', icon: Calculator, category: 'Vendas', permission: 'vendas.registrar', phase: 2, flag: 'simulador', summary: 'Troca, venda, pagamento e quanto o vendedor ganha.' },
  { n: 24, id: 'trocas', name: 'Conferência de trocas', path: '/trocas', icon: Repeat, category: 'Vendas', permission: 'comissoes.ver_proprias', phase: 2, flag: 'trocas', summary: 'Valor pago e avarias de cada troca contra a tabela.' },
  { n: 3, id: 'estoque', name: 'Estoque e preços', path: '/estoque', icon: Search, category: 'Estoque', permission: 'estoque.consultar', phase: 2, flag: 'estoque', summary: 'Busca por nome, código, IMEI, serial ou foto.', mobile: true },
  { n: 25, id: 'entrada', name: 'Entrada de produtos', path: '/entrada', icon: PackageCheck, category: 'Estoque', permission: 'compras.gerir', phase: 2, flag: 'entrada', summary: 'Nota de compra (XML ou foto) e IMEIs por foto ou bipe; o robô lança no Tenfront.' },
  { n: 4, id: 'conferencia', name: 'Conferência de estoque', path: '/conferencia', icon: ClipboardCheck, category: 'Estoque', permission: 'estoque.conferir', phase: 2, flag: 'conferencia', summary: 'Conferência digital por loja, categoria ou completa.' },
  { n: 5, id: 'scanner', name: 'Scanner', path: '/scanner', icon: ScanLine, category: 'Estoque', permission: 'scanner.usar', phase: 2, flag: 'scanner', summary: 'Códigos de barras, QR, IMEI e serial pela câmera.', mobile: true },
  { n: 6, id: 'reconhecimento', name: 'Reconhecimento por foto', path: '/reconhecimento', icon: Camera, category: 'Inteligência', permission: 'estoque.consultar', phase: 6, flag: 'reconhecimento', summary: 'A IA identifica o produto pela foto e confirma com você.' },
  { n: 7, id: 'crm', name: 'CRM e atendimento', path: '/crm', icon: MessagesSquare, category: 'Vendas', permission: 'crm.ver', phase: 5, flag: 'crm', summary: 'Métricas do Deep CRM cruzadas com as vendas.' },
  { n: 8, id: 'financeiro', name: 'Financeiro', path: '/financeiro', icon: Wallet, category: 'Financeiro', permission: 'financeiro.ver', phase: 4, flag: 'financeiro', summary: 'Dados do Pedroza Gestão: caixa, contas, resultado.' },
  { n: 9, id: 'metas', name: 'Metas', path: '/metas', icon: Target, category: 'Equipe', permission: 'metas.ver_proprias', phase: 5, flag: 'metas', summary: 'Metas por loja, equipe, vendedor e produto.' },
  { n: 10, id: 'comissoes', name: 'Comissões e bônus', path: '/comissoes', icon: Percent, category: 'Equipe', permission: 'comissoes.ver_proprias', phase: 5, flag: 'comissoes', summary: 'Motor de regras versionado, simulação e fechamento.' },
  { n: 11, id: 'ranking', name: 'Ranking', path: '/ranking', icon: Trophy, category: 'Equipe', permission: 'ranking.ver', phase: 5, flag: 'ranking', summary: 'Rankings e campanhas comerciais.' },
  { n: 12, id: 'funcionarios', name: 'Funcionários e permissões', path: '/admin/funcionarios', icon: Users, category: 'Sistema', permission: 'equipe.gerir', phase: 1, flag: 'funcionarios', summary: 'Cadastro, cargos, lojas e permissões.' },
  { n: 13, id: 'flash-ai', name: 'Flash AI', path: '/flash-ai', icon: Sparkles, category: 'Inteligência', permission: 'ia.usar', phase: 6, flag: 'flash_ai', summary: 'Assistente com dados reais, fontes e permissões.' },
  { n: 14, id: 'automacao', name: 'Central de automação', path: '/automacao', icon: Cpu, category: 'Sistema', permission: 'automacao.ver', phase: 1, flag: 'automacao', summary: 'Mac Mini, agente e fila de tarefas.' },
  { n: 15, id: 'relatorios', name: 'Relatórios', path: '/relatorios', icon: FileBarChart, category: 'Inteligência', permission: 'relatorios.ver', phase: 4, flag: 'relatorios', summary: 'Comerciais, financeiros e operacionais, com exportação.' },
  { n: 16, id: 'notificacoes', name: 'Notificações', path: '/notificacoes', icon: Bell, category: 'Visão geral', permission: 'dashboard.vendedor', phase: 1, flag: 'notificacoes', summary: 'Alertas de vendas, metas, cobranças e integrações.' },
  { n: 17, id: 'auditoria', name: 'Auditoria', path: '/auditoria', icon: ShieldCheck, category: 'Sistema', permission: 'auditoria.ver', phase: 1, flag: 'auditoria', summary: 'Quem fez o quê, quando e com qual resultado.' },
  { n: 18, id: 'integracoes', name: 'Integrações', path: '/integracoes', icon: Plug, category: 'Sistema', permission: 'integracoes.gerir', phase: 1, flag: 'integracoes', summary: 'Conectores, status real e testes.' },
  { n: 19, id: 'cobrancas', name: 'Cobranças', path: '/cobrancas', icon: HandCoins, category: 'Financeiro', permission: 'cobrancas.gerir', phase: 4, flag: 'cobrancas', summary: 'Agenda de recebíveis e inadimplência.' },
  { n: 20, id: 'distribuicao', name: 'Estoque da distribuição', path: '/distribuicao', icon: Truck, category: 'Compras', permission: 'distribuicao.ver', phase: 3, flag: 'distribuicao', summary: 'Preços dos distribuidores lidos do Facilist.' },
  { n: 21, id: 'prevendas', name: 'Pré-vendas', path: '/prevendas', icon: PackagePlus, category: 'Vendas', permission: 'prevendas.registrar', phase: 3, flag: 'prevendas', summary: 'Vendas sob encomenda do orçamento à entrega.' },
  { n: 22, id: 'compras', name: 'Compras', path: '/compras', icon: ShoppingCart, category: 'Compras', permission: 'compras.gerir', phase: 3, flag: 'compras', summary: 'Ordens internas, fornecedores e recebimento.' },
]

export const CATEGORY_ORDER: ModuleCategory[] = ['Visão geral', 'Vendas', 'Estoque', 'Compras', 'Financeiro', 'Equipe', 'Inteligência', 'Sistema']

/** Feature flags padrão. No banco: tabela `feature_flags`; o Admin liga e desliga. */
export const DEFAULT_FLAGS: Record<string, boolean> = Object.fromEntries(
  MODULES.map((m) => [m.flag, m.phase === 1]),
)
