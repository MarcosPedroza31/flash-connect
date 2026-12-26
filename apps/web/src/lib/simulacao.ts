import { formatBRL, formatDate } from '@/lib/format'

// Simulação salva e o orçamento que o cliente recebe. O orçamento nunca leva dados
// internos: comissão, bônus, taxas do cartão, desconto máximo, mínimo e máximo da troca.

export type SimItem = { nome: string; valor: string; busca?: string }
export type SimPay = { id: number; tipo: 'vista' | 'cartao'; valor: string; tabela: string; parcelas: number; desconto: string }

/** Campos do simulador, como foram digitados. */
export type SimForm = {
  tradeId: string
  tradeNome: string
  avarias: string[]
  oferta: string
  aparelho: SimItem
  acessorios: SimItem[]
  pays: SimPay[]
}

export type Orcamento = {
  itens: { nome: string; valor: number }[]
  troca: { nome: string; avarias: string[]; valor: number } | null
  aPagar: number
  pagamentos: { tipo: 'vista' | 'cartao'; parcelas: number; parcela: number; total: number; desconto: number }[]
  total: number
}

export type Simulacao = {
  id: string
  store_id: string
  seller_name: string
  customer_name: string
  customer_phone: string | null
  form: SimForm
  quote: Orcamento
  sale_request_id: string | null
  created_at: string
  updated_at: string
}

/** Dados que a Central de vendas usa para abrir já preenchida. */
export type SimulacaoParaVenda = Pick<Simulacao, 'id' | 'store_id' | 'customer_name' | 'quote' | 'sale_request_id'> & {
  /** Produto a procurar no estoque. */
  busca: string
  valorAparelho: number
  descontoVista: number
  /** Valor de cada pagamento para a loja (no cartão, sem o acréscimo que o cliente paga). */
  pagamentos: { tipo: 'vista' | 'cartao'; valor: number; parcelas: number }[]
}

/** Telefone brasileiro só com DDD e número; null se estiver incompleto. */
export function telefoneBR(s: string): string | null {
  let d = s.replace(/\D/g, '').replace(/^0+/, '')
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
  return /^[1-9]{2}\d{8,9}$/.test(d) ? d : null
}

export function textoPagamento(p: Orcamento['pagamentos'][number]) {
  if (p.tipo === 'vista') return `Pix ou dinheiro: ${formatBRL(p.total)}${p.desconto > 0 ? ` (já com ${formatBRL(p.desconto)} de desconto)` : ''}`
  return p.parcelas > 1
    ? `Cartão de crédito: ${p.parcelas}x de ${formatBRL(p.parcela)} (total ${formatBRL(p.total)})`
    : `Cartão de crédito: 1x de ${formatBRL(p.total)}`
}

export const AVISO = 'Valores sujeitos à disponibilidade do produto e à avaliação do aparelho na loja.'

export function mensagemWhatsApp(o: Orcamento, x: { cliente: string; loja: string; vendedor: string; data?: Date }) {
  const nome = x.cliente.trim().split(/\s+/)[0]
  const l = [`Olá${nome ? `, ${nome}` : ''}! Segue a sua simulação na *${x.loja}*:`, '']
  for (const i of o.itens) l.push(`• ${i.nome}: ${formatBRL(i.valor)}`)
  if (o.troca) {
    l.push(`• Seu ${o.troca.nome} na troca: − ${formatBRL(o.troca.valor)}`)
    if (o.troca.avarias.length) l.push(`  (avaliado com: ${o.troca.avarias.join(', ')})`)
  }
  l.push('')
  if (o.pagamentos.length) {
    l.push('*Pagamento*')
    for (const p of o.pagamentos) l.push(`• ${textoPagamento(p)}`)
    l.push('', `*Total a pagar: ${formatBRL(o.total)}*`)
  } else l.push(`*Total à vista: ${formatBRL(o.total)}*`)
  l.push('', `Simulação de ${formatDate(x.data ?? new Date())}. ${AVISO}`, '', x.vendedor)
  return l.join('\n')
}

export const linkWhatsApp = (telefone: string, texto: string) => `https://wa.me/55${telefone}?text=${encodeURIComponent(texto)}`
