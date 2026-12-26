import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FolderOpen, MessageCircle, Plus, Printer, Save, Search, ShoppingBag, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatBRL, formatDateTime, formatPhone } from '@/lib/format'
import { linkWhatsApp, mensagemWhatsApp, telefoneBR, type Orcamento, type SimForm, type SimItem as Item, type SimPay as Pay, type Simulacao, type SimulacaoParaVenda } from '@/lib/simulacao'
import { Alert, Button, Card, CardHeader, Input, PageHeader, Skeleton } from '@/components/ui'
import { OrcamentoImpresso } from '@/components/OrcamentoImpresso'
import { SimulacoesSalvas } from '@/components/SimulacoesSalvas'
import { cn } from '@/lib/utils'

// Simulador de troca, venda e pagamento. A simulação pode ser salva, enviada ao
// cliente, impressa e levada para a Central de vendas; nada é lançado no Tenfront
// daqui. Regras vêm da tela Comissões e regras.

type Store = { id: string; code: string; name: string; address: string | null; city: string | null }
type Rule = { store_id: string; venda_celular_pct: number; compra_usado_pct: number; venda_acessorio_pct: number; desconto_max_vista_pct: number; bonus_salvo_vista_pct: number; bonus_salvo_cartao_pct: number }
type FeeTable = { id: string; name: string }
type Fee = { table_id: string; installments: number; bank_rate: number; client_rate: number; max_discount: number | null }
type Trade = { id: string; brand: string; model: string; storage: string; min_value: number; max_value: number; damages: Record<string, number> }
type Damage = { id: string; name: string; kind: 'fixo' | 'pct'; value: number }

const num = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.')) || 0
const round2 = (v: number) => Math.round(v * 100) / 100
const pct = (v?: number) => String(v ?? 0).replace('.', ',')

function Line({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'muted' | 'success' }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-sm">
      <span className={cn(tone === 'muted' ? 'text-muted' : 'text-ink')}>{label}</span>
      <span className={cn('tabular', strong && 'text-[17px] font-bold', tone === 'success' && 'text-success font-semibold')}>{value}</span>
    </div>
  )
}

export function Simulador() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [d, setD] = useState<{ stores: Store[]; rules: Rule[]; tables: FeeTable[]; fees: Fee[]; trades: Trade[]; damages: Damage[] } | null>(null)
  const [storeId, setStoreId] = useState('')
  // Troca
  const [tradeId, setTradeId] = useState('')
  const [tradeQ, setTradeQ] = useState('')
  const [avarias, setAvarias] = useState<string[]>([])
  const [oferta, setOferta] = useState('')
  // Venda
  const [aparelho, setAparelho] = useState<Item>({ nome: '', valor: '' })
  const [acessorios, setAcessorios] = useState<Item[]>([])
  const [busca, setBusca] = useState('')
  const [achados, setAchados] = useState<{ produto: string; memoria: string | null; cor: string | null; loja: string; preco: number }[] | null>(null)
  const [buscando, setBuscando] = useState(false)
  // Pagamento
  const [pays, setPays] = useState<Pay[]>([])
  // Cliente e simulação salva
  const [cliente, setCliente] = useState('')
  const [telefone, setTelefone] = useState('')
  const [salva, setSalva] = useState<Simulacao | null>(null)
  const [verSalvas, setVerSalvas] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)

  const load = useCallback(async () => {
    if (!supabase) return
    const [s, r, t, f, tr, dm] = await Promise.all([
      supabase.from('stores').select('id, code, name, address, city').eq('active', true).neq('code', 'cd').order('name'),
      supabase.from('commission_rules').select('*'),
      supabase.from('card_fee_tables').select('id, name').eq('active', true).order('name'),
      supabase.from('card_fees').select('*'),
      supabase.from('trade_in_prices').select('id, brand, model, storage, min_value, max_value, damages').eq('active', true).order('brand').order('model'),
      supabase.from('trade_in_damages').select('id, name, kind, value').eq('active', true).order('name'),
    ])
    const stores = (s.data ?? []) as Store[]
    setD({
      stores,
      rules: ((r.data ?? []) as Record<string, unknown>[]).map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'store_id' ? v : Number(v)])) as unknown as Rule),
      tables: (t.data ?? []) as FeeTable[],
      fees: ((f.data ?? []) as Fee[]).map((x) => ({ ...x, bank_rate: Number(x.bank_rate), client_rate: Number(x.client_rate), max_discount: x.max_discount == null ? null : Number(x.max_discount) })),
      trades: ((tr.data ?? []) as Trade[]).map((x) => ({ ...x, min_value: Number(x.min_value), max_value: Number(x.max_value) })),
      damages: ((dm.data ?? []) as Damage[]).map((x) => ({ ...x, value: Number(x.value) })),
    })
    const mine = stores.find((x) => profile?.store_name && x.name === profile.store_name)
    setStoreId((cur) => cur || mine?.id || stores[0]?.id || '')
  }, [profile?.store_name])
  useEffect(() => { void load() }, [load])

  const rule = d?.rules.find((r) => r.store_id === storeId)
  const trade = d?.trades.find((t) => t.id === tradeId)

  // Troca: avarias descontam do mínimo e do máximo.
  const troca = useMemo(() => {
    if (!trade || !d) return null
    // Valor da avaria neste modelo (tabela de troca); sem valor no modelo, usa o padrão da avaria.
    const desc = (base: number) => d.damages.filter((x) => avarias.includes(x.id)).reduce((t, x) => {
      const doModelo = trade.damages?.[x.name]
      if (doModelo != null) return t + Number(doModelo)
      return t + (x.kind === 'fixo' ? x.value : (base * x.value) / 100)
    }, 0)
    const min = Math.max(0, round2(trade.min_value - desc(trade.min_value)))
    const max = Math.max(min, round2(trade.max_value - desc(trade.max_value)))
    const ofertado = oferta.trim() === '' ? min : num(oferta)
    const economia = Math.max(0, round2(max - ofertado))
    return { min, max, med: round2((min + max) / 2), ofertado, economia, acimaDoMax: ofertado > max }
  }, [trade, d, avarias, oferta])

  const valorAparelho = num(aparelho.valor)
  const valorAcess = acessorios.reduce((t, a) => t + num(a.valor), 0)
  const valorTroca = troca?.ofertado ?? 0
  const aPagar = Math.max(0, round2(valorAparelho + valorAcess - valorTroca))

  const pagamentos = useMemo(() => pays.map((p) => {
    const v = num(p.valor)
    const desconto = num(p.desconto)
    if (p.tipo === 'vista') {
      const max = round2((v * (rule?.desconto_max_vista_pct ?? 0)) / 100)
      const dado = Math.min(desconto, max)
      const salvo = round2(max - dado)
      return { ...p, v, cliente: round2(v - dado), max, dado, salvo, bonus: round2((salvo * (rule?.bonus_salvo_vista_pct ?? 0)) / 100), parcela: null as number | null, fee: null as Fee | null }
    }
    const fee = d?.fees.find((f) => f.table_id === p.tabela && f.installments === p.parcelas) ?? null
    const cr = fee?.client_rate ?? 0
    const bruto = cr < 100 ? round2(v / (1 - cr / 100)) : v // valor no cartão para a loja receber v pela taxa padrão
    const maxPct = fee ? (fee.max_discount ?? Math.max(0, fee.client_rate - fee.bank_rate)) : 0
    const max = round2((bruto * maxPct) / 100)
    const dado = Math.min(desconto, max)
    const salvo = round2(max - dado)
    const cliente = round2(bruto - dado)
    return { ...p, v, cliente, max, dado, salvo, bonus: round2((salvo * (rule?.bonus_salvo_cartao_pct ?? 0)) / 100), parcela: round2(cliente / p.parcelas), fee }
  }), [pays, d, rule])

  const pago = pagamentos.reduce((t, p) => t + p.v, 0)
  const falta = round2(aPagar - pago)

  const com = {
    aparelho: round2((valorAparelho * (rule?.venda_celular_pct ?? 0)) / 100),
    acessorios: round2((valorAcess * (rule?.venda_acessorio_pct ?? 0)) / 100),
    troca: round2(((troca?.economia ?? 0) * (rule?.compra_usado_pct ?? 0)) / 100),
    descontos: round2(pagamentos.reduce((t, p) => t + p.bonus, 0)),
  }
  const totalVendedor = round2(com.aparelho + com.acessorios + com.troca + com.descontos)

  // O que o cliente vê: sem comissão, taxas, desconto máximo nem limites da troca.
  const itensOrc = [aparelho, ...acessorios].map((x, i) => ({ nome: x.nome.trim() || (i === 0 ? 'Aparelho' : 'Acessório'), valor: num(x.valor) })).filter((x) => x.valor > 0)
  const orcamento: Orcamento = {
    itens: itensOrc,
    troca: trade && troca ? { nome: [trade.brand === 'Apple' ? null : trade.brand, trade.model, trade.storage].filter(Boolean).join(' '), avarias: (d?.damages ?? []).filter((x) => avarias.includes(x.id)).map((x) => x.name), valor: valorTroca } : null,
    aPagar,
    pagamentos: pagamentos.filter((p) => p.v > 0).map((p) => ({ tipo: p.tipo, parcelas: p.tipo === 'cartao' ? p.parcelas : 1, parcela: p.parcela ?? p.cliente, total: p.cliente, desconto: p.tipo === 'vista' ? p.dado : 0 })),
    total: pago > 0 ? round2(pagamentos.reduce((t, p) => t + p.cliente, 0)) : aPagar,
  }
  const fone = telefoneBR(telefone)
  const vendedor = salva?.seller_name ?? profile?.full_name ?? ''
  const loja = d?.stores.find((x) => x.id === storeId)
  const faltaParaSalvar = !cliente.trim() ? 'Informe o nome do cliente.'
    : telefone.trim() && !fone ? 'Telefone incompleto: use DDD e número.'
    : !itensOrc.length && !orcamento.troca ? 'Preencha o aparelho, um acessório ou a troca.' : null
  const faltaParaEnviar = !itensOrc.length ? 'Informe o valor do aparelho ou de um acessório.'
    : pago > 0 && Math.abs(falta) > 0.009 ? `O pagamento não fecha: ${falta > 0 ? 'faltam' : 'sobram'} ${formatBRL(Math.abs(falta))}.` : null
  const form: SimForm = { tradeId, tradeNome: orcamento.troca?.nome ?? '', avarias, oferta, aparelho, acessorios, pays }
  // Reaberta depois de mudar a tabela de troca ou as taxas: os valores são os de hoje.
  const mudou = salva && JSON.stringify([salva.form.tradeId, salva.form.avarias, salva.form.oferta, salva.form.aparelho.valor, salva.form.acessorios.map((a) => a.valor), salva.form.pays.map((p) => [p.valor, p.tabela, p.parcelas, p.desconto])])
    === JSON.stringify([tradeId, avarias, oferta, aparelho.valor, acessorios.map((a) => a.valor), pays.map((p) => [p.valor, p.tabela, p.parcelas, p.desconto])])
    && storeId === salva.store_id && (Math.abs(salva.quote.total - orcamento.total) > 0.009 || Math.abs((salva.quote.troca?.valor ?? 0) - valorTroca) > 0.009)

  async function salvar(): Promise<Simulacao | null> {
    if (!supabase || faltaParaSalvar || salvando) return null
    setSalvando(true); setMsg(null)
    const linha = { store_id: storeId, customer_name: cliente.trim(), customer_phone: fone, form, quote: orcamento }
    const { data, error } = await (salva
      ? supabase.from('simulations').update(linha).eq('id', salva.id)
      : supabase.from('simulations').insert(linha)).select('*').single()
    setSalvando(false)
    if (error) { setMsg({ tone: 'danger', text: 'Não foi possível salvar a simulação. Tente novamente.' }); return null }
    setSalva(data as Simulacao)
    setMsg({ tone: 'success', text: 'Simulação salva.' })
    return data as Simulacao
  }

  function preencher(s: Simulacao | null) {
    const f = s?.form
    setSalva(s); setMsg(null); setVerSalvas(false); setAchados(null); setBusca('')
    if (s) setStoreId(s.store_id)
    setCliente(s?.customer_name ?? ''); setTelefone(s?.customer_phone ? formatPhone(s.customer_phone) : '')
    setTradeId(f?.tradeId ?? ''); setTradeQ(f?.tradeNome ?? ''); setAvarias(f?.avarias ?? []); setOferta(f?.oferta ?? '')
    setAparelho(f?.aparelho ?? { nome: '', valor: '' }); setAcessorios(f?.acessorios ?? []); setPays(f?.pays ?? [])
  }

  async function virarVenda() {
    const s = await salvar()
    if (!s) return
    const simulacao: SimulacaoParaVenda = { id: s.id, store_id: s.store_id, customer_name: s.customer_name, quote: s.quote, sale_request_id: s.sale_request_id, busca: aparelho.busca ?? aparelho.nome,
      valorAparelho, descontoVista: round2(pagamentos.reduce((t, p) => t + (p.tipo === 'vista' ? p.dado : 0), 0)),
      pagamentos: pagamentos.filter((p) => p.v > 0).map((p) => ({ tipo: p.tipo, valor: p.tipo === 'vista' ? p.cliente : p.v, parcelas: p.parcelas })) }
    navigate('/vendas', { state: { simulacao } })
  }

  async function buscarEstoque() {
    if (!supabase || busca.trim().length < 2) return
    setBuscando(true)
    const { data } = await supabase.functions.invoke('tenfront', { body: { acao: 'estoque', busca: busca.trim() } })
    const itens = (data?.ok ? data.itens : []) as { produto: string; memoria: string | null; cor: string | null; loja: string; preco_varejo_cents: number | null }[]
    const m = new Map<string, { produto: string; memoria: string | null; cor: string | null; loja: string; preco: number }>()
    for (const i of itens) {
      if (!i.preco_varejo_cents) continue
      const k = [i.produto, i.memoria, i.cor, i.loja, i.preco_varejo_cents].join('|')
      if (!m.has(k)) m.set(k, { produto: i.produto, memoria: i.memoria, cor: i.cor, loja: i.loja, preco: i.preco_varejo_cents / 100 })
    }
    setAchados([...m.values()].slice(0, 30))
    setBuscando(false)
  }

  function addPay(tipo: Pay['tipo']) {
    const restante = Math.max(0, falta)
    setPays([...pays, { id: Date.now(), tipo, valor: restante ? String(restante).replace('.', ',') : '', tabela: d?.tables[0]?.id ?? '', parcelas: 1, desconto: '' }])
  }
  const upd = (id: number, patch: Partial<Pay>) => setPays(pays.map((p) => (p.id === id ? { ...p, ...patch } : p)))

  if (!d) return <><PageHeader title="Simulador" /><Skeleton className="h-96" /></>
  const tradeList = d.trades.filter((t) => `${t.brand} ${t.model} ${t.storage}`.toLowerCase().includes(tradeQ.toLowerCase())).slice(0, 12)

  return (
    <>
      <PageHeader title="Simulador" subtitle="Troca, venda e pagamento, com o que o vendedor ganha. Nada é lançado no Tenfront."
        actions={<>
          <Button variant="secondary" onClick={() => setVerSalvas(!verSalvas)} aria-expanded={verSalvas}><FolderOpen className="size-4" aria-hidden />Salvas</Button>
          <Button variant="secondary" onClick={() => preencher(null)}><Plus className="size-4" aria-hidden />Nova</Button>
        </>} />
      {verSalvas && <SimulacoesSalvas lojas={d.stores} onAbrir={preencher} />}
      {salva && <p className="mb-3 text-sm text-muted">Simulação de <strong className="text-ink">{salva.customer_name}</strong>, salva em {formatDateTime(salva.updated_at)} por {salva.seller_name}{salva.sale_request_id ? '. Já virou pedido na Central de vendas.' : '.'}</p>}
      {mudou && <div className="mb-3"><Alert tone="warning" title="Os valores mudaram desde que a simulação foi salva.">A tabela de troca ou as taxas foram alteradas. {valorTroca !== (salva.quote.troca?.valor ?? 0) && `Troca: antes ${formatBRL(salva.quote.troca?.valor ?? 0)}, agora ${formatBRL(valorTroca)}. `}{salva.quote.total !== orcamento.total && `Total: antes ${formatBRL(salva.quote.total)}, agora ${formatBRL(orcamento.total)}. `} Confira antes de enviar ao cliente.</Alert></div>}
      <div className="mb-3 flex flex-wrap gap-2">
        {d.stores.map((s) => (
          <button key={s.id} onClick={() => setStoreId(s.id)} className={cn('h-9 rounded-xl px-3 text-sm font-semibold', storeId === s.id ? 'bg-primary text-primary-ink' : 'bg-ink/6 text-muted')}>{s.name}</button>
        ))}
      </div>
      {!rule && <Alert tone="warning" title="Esta loja ainda não tem regras de comissão cadastradas." />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:col-span-2">
          <Card>
            <CardHeader title="Troca" subtitle="Aparelho que o cliente dá na troca" />
            <div className="grid gap-3 p-5 pt-2">
              {d.trades.length === 0 ? <p className="text-sm text-muted">A tabela de troca está vazia. Cadastre os aparelhos em Comissões e regras.</p> : (
                <>
                  <Input id="troca-busca" placeholder="Buscar modelo (ex.: iPhone 13)" value={tradeQ} onChange={(e) => { setTradeQ(e.target.value); setTradeId('') }} />
                  {!trade && tradeQ && (
                    <ul className="grid gap-1">
                      {tradeList.map((t) => (
                        <li key={t.id}><button onClick={() => { setTradeId(t.id); setTradeQ(`${t.brand} ${t.model} ${t.storage}`.trim()); setOferta('') }} className="w-full rounded-xl bg-bg px-3 py-2 text-left text-sm">{t.brand} {t.model} {t.storage}</button></li>
                      ))}
                    </ul>
                  )}
                  {trade && troca && (
                    <>
                      {d.damages.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {d.damages.filter((x) => trade.damages?.[x.name] != null || x.value > 0).map((x) => (
                            <button key={x.id} onClick={() => setAvarias(avarias.includes(x.id) ? avarias.filter((a) => a !== x.id) : [...avarias, x.id])}
                              className={cn('h-8 rounded-full px-3 text-xs font-semibold', avarias.includes(x.id) ? 'bg-danger/15 text-danger' : 'bg-ink/6 text-muted')}>{x.name}{trade.damages?.[x.name] != null ? ` −${formatBRL(Number(trade.damages[x.name]))}` : ''}</button>
                          ))}
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-2 text-center">
                        {[['Mínima', troca.min], ['Média', troca.med], ['Máxima', troca.max]].map(([l, v]) => (
                          <div key={l as string} className="rounded-xl bg-bg p-3"><p className="text-xs text-muted">{l}</p><p className="tabular font-bold">{formatBRL(v as number)}</p></div>
                        ))}
                      </div>
                      <Input id="troca-oferta" label="Valor fechado com o cliente (R$)" inputMode="decimal" placeholder={String(troca.min).replace('.', ',')} value={oferta} onChange={(e) => setOferta(e.target.value)}
                        hint={troca.acimaDoMax ? 'Acima do máximo da tabela.' : `Economia para a loja: ${formatBRL(troca.economia)}`} />
                      <div><Button variant="secondary" size="sm" onClick={() => { setTradeId(''); setTradeQ(''); setAvarias([]); setOferta('') }}>Remover troca</Button></div>
                    </>
                  )}
                </>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Venda" subtitle="Aparelho e acessórios" />
            <div className="grid gap-3 p-5 pt-2">
              <div className="flex gap-2">
                <div className="min-w-0 flex-1"><Input id="v-busca" className="w-full" placeholder="Buscar no estoque do Tenfront" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void buscarEstoque() }} /></div>
                <Button variant="secondary" onClick={buscarEstoque} loading={buscando}><Search className="size-4" aria-hidden />Buscar</Button>
              </div>
              {achados && (
                <ul className="grid max-h-60 gap-1 overflow-auto">
                  {achados.length === 0 && <li className="text-sm text-muted">Nada encontrado.</li>}
                  {achados.map((a, i) => (
                    <li key={i}><button onClick={() => { setAparelho({ nome: [a.produto, a.memoria, a.cor].filter(Boolean).join(' '), valor: String(a.preco).replace('.', ','), busca: a.produto }); setAchados(null) }}
                      className="flex w-full justify-between gap-2 rounded-xl bg-bg px-3 py-2 text-left text-sm">
                      <span className="truncate">{[a.produto, a.memoria, a.cor].filter(Boolean).join(' · ')} <span className="text-muted">({a.loja})</span></span>
                      <span className="tabular">{formatBRL(a.preco)}</span>
                    </button></li>
                  ))}
                </ul>
              )}
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="sm:col-span-2"><Input id="v-nome" label="Aparelho" value={aparelho.nome} onChange={(e) => setAparelho({ nome: e.target.value, valor: aparelho.valor })} /></div>
                <Input id="v-valor" label="Valor à vista (R$)" inputMode="decimal" value={aparelho.valor} onChange={(e) => setAparelho({ ...aparelho, valor: e.target.value })} />
              </div>
              {acessorios.map((a, i) => (
                <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
                  <Input id={`a-n-${i}`} placeholder="Acessório" value={a.nome} onChange={(e) => setAcessorios(acessorios.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)))} />
                  <Input id={`a-v-${i}`} placeholder="R$" inputMode="decimal" value={a.valor} onChange={(e) => setAcessorios(acessorios.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)))} />
                  <button aria-label="Remover acessório" onClick={() => setAcessorios(acessorios.filter((_, j) => j !== i))} className="h-11 px-2 text-muted"><Trash2 className="size-4" /></button>
                </div>
              ))}
              <div><Button variant="secondary" size="sm" onClick={() => setAcessorios([...acessorios, { nome: '', valor: '' }])}><Plus className="size-4" aria-hidden />Acessório</Button></div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Pagamento" subtitle={`A pagar: ${formatBRL(aPagar)}${falta > 0.009 ? ` · faltam ${formatBRL(falta)}` : falta < -0.009 ? ` · ${formatBRL(-falta)} a mais` : ' · fechado'}`} />
            <div className="grid gap-3 p-5 pt-2">
              {pagamentos.map((p) => (
                <div key={p.id} className="grid gap-2 rounded-2xl bg-bg p-3">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold">{p.tipo === 'vista' ? 'Pix ou dinheiro' : 'Cartão de crédito'}</p>
                    <button aria-label="Remover pagamento" onClick={() => setPays(pays.filter((x) => x.id !== p.id))} className="p-1 text-muted"><Trash2 className="size-4" /></button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-4">
                    <Input id={`p-v-${p.id}`} label="Valor do pedido (R$)" inputMode="decimal" value={p.valor} onChange={(e) => upd(p.id, { valor: e.target.value })} />
                    {p.tipo === 'cartao' && (
                      <>
                        <label className="flex flex-col gap-1.5 text-sm font-medium">Máquina
                          <select value={p.tabela} onChange={(e) => upd(p.id, { tabela: e.target.value })} className="h-11 rounded-xl border border-line bg-surface px-2">
                            {d.tables.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm font-medium">Parcelas
                          <select value={p.parcelas} onChange={(e) => upd(p.id, { parcelas: Number(e.target.value) })} className="h-11 rounded-xl border border-line bg-surface px-2">
                            {d.fees.filter((f) => f.table_id === p.tabela).sort((a, b) => a.installments - b.installments).map((f) => <option key={f.installments} value={f.installments}>{f.installments}x</option>)}
                          </select>
                        </label>
                      </>
                    )}
                    <Input id={`p-d-${p.id}`} label="Desconto dado (R$)" inputMode="decimal" value={p.desconto} onChange={(e) => upd(p.id, { desconto: e.target.value })} hint={`máximo ${formatBRL(p.max)}`} />
                  </div>
                  <div className="text-sm">
                    {p.tipo === 'cartao' && p.fee && <Line tone="muted" label={`Taxa padrão ${String(p.fee.client_rate).replace('.', ',')}% · real ${String(p.fee.bank_rate).replace('.', ',')}%`} value="" />}
                    <Line label="Cliente paga" value={`${formatBRL(p.cliente)}${p.parcela && p.parcelas > 1 ? ` · ${p.parcelas}x de ${formatBRL(p.parcela)}` : ''}`} strong />
                    {num(p.desconto) > p.max && <p className="text-xs text-danger">Desconto acima do máximo permitido; foi considerado o máximo.</p>}
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => addPay('vista')}><Plus className="size-4" aria-hidden />Pix ou dinheiro</Button>
                <Button variant="secondary" size="sm" onClick={() => addPay('cartao')} disabled={!d.tables.length}><Plus className="size-4" aria-hidden />Cartão</Button>
              </div>
            </div>
          </Card>

          <Card className="grid gap-3 p-5">
            <p className="font-semibold">Cliente</p>
            <div className="grid gap-3 sm:grid-cols-2">
            <Input id="c-nome" label="Nome" value={cliente} maxLength={120} onChange={(e) => setCliente(e.target.value)} autoComplete="off" />
            <Input id="c-fone" label="WhatsApp" type="tel" inputMode="tel" placeholder="(73) 99999-9999" value={telefone} onChange={(e) => setTelefone(e.target.value)} autoComplete="off" />
            </div>
            <Button onClick={() => void salvar()} loading={salvando} disabled={Boolean(faltaParaSalvar)}><Save className="size-4" aria-hidden />{salva ? 'Salvar alterações' : 'Salvar simulação'}</Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" disabled={Boolean(faltaParaSalvar || faltaParaEnviar) || !fone} onClick={() => {
                // Abre na hora do toque: depois de esperar o salvamento, o celular bloquearia a janela.
                window.open(linkWhatsApp(fone!, mensagemWhatsApp(orcamento, { cliente, loja: loja?.name ?? 'Flashop', vendedor })), '_blank', 'noopener')
                void salvar()
              }}><MessageCircle className="size-4" aria-hidden />WhatsApp</Button>
              <Button variant="secondary" disabled={Boolean(faltaParaEnviar)} onClick={() => { window.print(); void salvar() }}><Printer className="size-4" aria-hidden />Imprimir</Button>
            </div>
            <Button variant="secondary" disabled={Boolean(faltaParaSalvar || faltaParaEnviar) || salvando} onClick={() => void virarVenda()}><ShoppingBag className="size-4" aria-hidden />Virar venda</Button>
            {(faltaParaSalvar || faltaParaEnviar) && <p className="text-xs text-muted">{faltaParaSalvar ?? faltaParaEnviar}</p>}
            {msg && <p role={msg.tone === 'danger' ? 'alert' : 'status'} className={cn('text-sm font-medium', msg.tone === 'danger' ? 'text-danger' : 'text-success')}>{msg.text}</p>}
            <p className="text-xs text-muted">O cliente recebe só produtos, troca e pagamento. Sua comissão e as taxas não aparecem.</p>
          </Card>
        </div>

        <Card className="h-fit p-5 lg:sticky lg:top-20">
          <p className="font-semibold">Resumo para o vendedor</p>
          <div className="mt-2 divide-y divide-line">
            <div className="pb-2">
              <Line label="Aparelho" value={formatBRL(valorAparelho)} />
              <Line label="Acessórios" value={formatBRL(valorAcess)} />
              <Line label="Troca" value={`− ${formatBRL(valorTroca)}`} />
              <Line label="Cliente paga no total" value={formatBRL(pagamentos.reduce((t, p) => t + p.cliente, 0))} strong />
            </div>
            <div className="py-2">
              <Line tone="muted" label={`Comissão do aparelho (${pct(rule?.venda_celular_pct)}%)`} value={formatBRL(com.aparelho)} />
              <Line tone="muted" label={`Comissão de acessórios (${pct(rule?.venda_acessorio_pct)}%)`} value={formatBRL(com.acessorios)} />
              <Line tone="muted" label={`Bônus da troca (${pct(rule?.compra_usado_pct)}% de ${formatBRL(troca?.economia ?? 0)})`} value={formatBRL(com.troca)} />
              <Line tone="muted" label="Bônus do desconto não dado" value={formatBRL(com.descontos)} />
            </div>
            <div className="pt-2"><Line label="Você recebe" value={formatBRL(totalVendedor)} strong tone="success" /></div>
          </div>
          <p className="mt-3 text-xs text-muted">Valores estimados pelas regras da loja. A comissão só vale depois que a venda é concluída no Tenfront.</p>
        </Card>
      </div>
      <OrcamentoImpresso orcamento={orcamento} cliente={cliente} telefone={fone} vendedor={vendedor} loja={loja} />
    </>
  )
}
