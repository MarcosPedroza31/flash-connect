// DADOS DE DEMONSTRAÇÃO. Fictícios. Só são usados quando o app roda sem Supabase
// (modo demonstração) e toda tela que os exibe mostra o selo <DemoBadge />.
// Nunca misturar com dados reais.

export const DEMO_UPDATED_AT = new Date().toISOString()

export const demoSalesByDay = [
  { dia: '01/12', valor: 18400 }, { dia: '02/12', valor: 22150 }, { dia: '03/12', valor: 15900 },
  { dia: '04/12', valor: 27300 }, { dia: '05/12', valor: 31200 }, { dia: '06/12', valor: 24800 },
  { dia: '07/12', valor: 12600 }, { dia: '08/12', valor: 21900 }, { dia: '09/12', valor: 19750 },
]

export const demoExecutive = {
  faturamentoHoje: 19750, faturamentoSemana: 98050, faturamentoMes: 193_000,
  metaMes: 420_000, vendasMes: 142, ticketMedio: 1359.15, margemBruta: 0.214,
  atendimentosMes: 611, conversao: 0.232, comissoesPrevistas: 5790, contasReceber: 38_420, inadimplencia: 0.041,
  prevendasAbertas: 7, comprasPendentes: 3,
}

export const demoByStore = [
  { loja: 'Loja A', valor: 86_400 }, { loja: 'Loja B', valor: 61_200 }, { loja: 'Loja C', valor: 45_400 },
]

export const demoAlerts = [
  { id: 1, tone: 'warning' as const, text: '2 vendas aguardando verificação no Tenfront' },
  { id: 2, tone: 'danger' as const, text: '4 cobranças vencem amanhã' },
  { id: 3, tone: 'info' as const, text: 'Distribuição atualizada hoje às 12:30' },
]

export const demoSeller = {
  nome: 'Vendedor demonstração', vendidoMes: 38_900, metaMes: 60_000, vendasMes: 27, comissaoPrevista: 1167,
  posicaoRanking: 2, ultimasVendas: [
    { id: 'V-1042', produto: 'Smartphone 128 GB', valor: 2899, status: 'concluida' as const, hora: '10:42' },
    { id: 'V-1043', produto: 'Fone Bluetooth', valor: 249.9, status: 'aguardando_verificacao' as const, hora: '11:15' },
    { id: 'V-1044', produto: 'Carregador 20 W', valor: 129.9, status: 'na_fila' as const, hora: '11:31' },
  ],
}

export const demoEmployees = [
  { id: 'e1', nome: 'Ana Demo', email: 'ana@demo.local', cargo: 'gerente', loja: 'Loja A', ativo: true, limiteDesconto: 0.1 },
  { id: 'e2', nome: 'Bruno Demo', email: 'bruno@demo.local', cargo: 'vendedor', loja: 'Loja A', ativo: true, limiteDesconto: 0.05 },
  { id: 'e3', nome: 'Carla Demo', email: 'carla@demo.local', cargo: 'vendedor', loja: 'Loja B', ativo: true, limiteDesconto: 0.05 },
  { id: 'e4', nome: 'Diego Demo', email: 'diego@demo.local', cargo: 'estoquista', loja: 'Loja C', ativo: false, limiteDesconto: 0 },
]

export const demoStores = [
  { id: 's1', nome: 'Loja A', cidade: 'Cidade A', ativa: true },
  { id: 's2', nome: 'Loja B', cidade: 'Cidade A', ativa: true },
  { id: 's3', nome: 'Loja C', cidade: 'Cidade B', ativa: true },
]

const now = Date.now()
const ago = (min: number) => new Date(now - min * 60_000).toISOString()

export const demoJobs = [
  { id: 'job-0007', tipo: 'lancar_venda_tenfront', status: 'em_execucao', prioridade: 1, responsavel: 'Bruno Demo', criado_em: ago(2), tentativas: 1, resultado: null },
  { id: 'job-0006', tipo: 'lancar_venda_tenfront', status: 'aguardando_verificacao', prioridade: 1, responsavel: 'Carla Demo', criado_em: ago(9), tentativas: 1, resultado: 'Lançada; conferindo no Tenfront' },
  { id: 'job-0005', tipo: 'sincronizar_facilist', status: 'concluida', prioridade: 3, responsavel: 'Agendamento', criado_em: ago(95), tentativas: 1, resultado: '1.284 itens atualizados' },
  { id: 'job-0004', tipo: 'lancar_venda_tenfront', status: 'resultado_incerto', prioridade: 1, responsavel: 'Bruno Demo', criado_em: ago(140), tentativas: 1, resultado: 'Tempo esgotado ao salvar; precisa conferir antes de repetir' },
  { id: 'job-0003', tipo: 'lancar_venda_tenfront', status: 'falhou', prioridade: 1, responsavel: 'Ana Demo', criado_em: ago(300), tentativas: 3, resultado: 'Produto sem estoque no Tenfront' },
  { id: 'job-0002', tipo: 'lancar_venda_tenfront', status: 'aguardando_aprovacao', prioridade: 2, responsavel: 'Carla Demo', criado_em: ago(12), tentativas: 0, resultado: 'Desconto de 12% acima do limite' },
]

export const demoAgent = { nome: 'Mac Mini · Flashop', online: true, ultimoSinal: ago(0.4), versao: '0.1.0', tarefasHoje: 23, tempoMedioSeg: 41 }
