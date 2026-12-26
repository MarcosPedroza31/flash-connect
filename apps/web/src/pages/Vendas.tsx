import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Plus, Search, Send, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatBRL, formatDateTime } from '@/lib/format'
import { Alert, Badge, Button, Card, CardHeader, Input, PageHeader, Skeleton } from '@/components/ui'
import { cn } from '@/lib/utils'
import { LeitorCodigo } from '@/components/LeitorCodigo'
import { textoPagamento, type SimulacaoParaVenda } from '@/lib/simulacao'

// Central de vendas: monta o atendimento (cliente, troca, produtos, pagamento),
// manda para aprovação e o robô lança no Tenfront pelo Atendimento completo.
// A venda só aparece como concluída depois que a API do Tenfront mostra o atendimento.

type Store = { id: string; code: string; name: string }
type Achado = { tipo: 'unidade' | 'saldo'; codigo: string; produto: string; sku: string | null; memoria: string | null; cor: string | null; imei: string | null; preco_varejo_cents: number | null; quantidade: number }
type Item = { key: string; nome: string; imei: string | null; sku: string | null; valor_cents: number; desconto: string }
type Troca = { key: string; produto: string; imei: string; cor: string; avarias: string[]; proposta: string }
type Pag = { key: string; forma: 'Dinheiro' | 'Pix' | 'TED' | 'Cartão'; valor: string; maquina: string; bandeira: string; parcelas: string }
type Pedido = { id: string; created_at: string; status: string; total_cents: number; customer: { documento: string; nome?: string } | null; seller_name: string | null; tenfront_sale_ref: string | null; job_id: string | null }

// Listas como estão no Tenfront (mapeadas em 14/12/2026).
const AVARIAS = ['Bateria', 'Botão power', 'Câmera frontal', 'Câmeras traseira', 'Face ID', 'Flex auricular', 'Flex botões', 'Lente de câmera', 'Marcas de uso (Fraco)', 'NFC', 'Tela', 'Vidro traseiro']
const MAQUINAS = ['BOLETO PAYJOY', 'INFINITY VM CNPJ', 'PAGBANK', 'REDE CRÉDITO', 'REDE DEBITO', 'REDE PARA APARELHO', 'STONE VM', 'SUMUP']
const BANDEIRAS = ['Mastercard', 'Visa', 'Elo', 'American Express', 'Outras']
const PARCELAS = ['Débito', ...Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0'))]
const JOB: Record<string, { label: string; tone: 'neutral' | 'warning' | 'info' | 'success' | 'danger' }> = {
  aguardando_aprovacao: { label: 'Aguardando aprovação', tone: 'warning' },
  na_fila: { label: 'Na fila do robô', tone: 'info' },
  em_execucao: { label: 'Robô preenchendo', tone: 'info' },
  aguardando_verificacao: { label: 'Conferindo no Tenfront', tone: 'info' },
  concluida: { label: 'Lançada no Tenfront', tone: 'success' },
  falhou: { label: 'Falhou', tone: 'danger' },
  cancelada: { label: 'Cancelada', tone: 'neutral' },
  resultado_incerto: { label: 'Precisa conferir', tone: 'warning' },
}

const num = (s: string) => Math.round((Number(String(s).replace(/\./g, '').replace(',', '.')) || 0) * 100)
const brl = (c: number) => formatBRL(c / 100)
const uid = () => Math.random().toString(36).slice(2)
const reais = (v: number) => v.toFixed(2).replace('.', ',')
const selectCls = 'h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px] text-ink'

export function Vendas() {
  const { profile, can } = useAuth()
  const verTodas = can('vendas.ver_todas')
  const [stores, setStores] = useState<Store[]>([])
  // Veio do botão "Virar venda" do simulador: abre com cliente, troca e pagamento prontos.
  const navigate = useNavigate()
  const sim = (useLocation().state as { simulacao?: SimulacaoParaVenda } | null)?.simulacao ?? null
  const [storeId, setStoreId] = useState(sim?.store_id ?? '')
  const [vendedores, setVendedores] = useState<Record<string, string[]>>({})
  const [vendedor, setVendedor] = useState('')
  const [doc, setDoc] = useState('')
  const [nome, setNome] = useState(sim?.customer_name ?? '')
  const [itens, setItens] = useState<Item[]>([])
  const [trocas, setTrocas] = useState<Troca[]>(() => (sim?.quote.troca ? [{ key: uid(), produto: sim.quote.troca.nome, imei: '', cor: '', avarias: sim.quote.troca.avarias.filter((a) => AVARIAS.includes(a)), proposta: reais(sim.quote.troca.valor) }] : []))
  const [pags, setPags] = useState<Pag[]>(() => (sim?.pagamentos ?? []).map((p) => ({ key: uid(), forma: p.tipo === 'vista' ? 'Pix' : 'Cartão', valor: reais(p.valor), maquina: '', bandeira: '', parcelas: p.tipo === 'cartao' ? String(p.parcelas).padStart(2, '0') : '' })))
  const [obs, setObs] = useState('')
  const [busca, setBusca] = useState(sim?.busca ?? '')
  const [achados, setAchados] = useState<Achado[] | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const [pedidos, setPedidos] = useState<(Pedido & { job_status?: string; job_resumo?: string | null })[] | null>(null)

  const store = stores.find((s) => s.id === storeId)

  const loadPedidos = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase.from('sale_requests').select('id, created_at, status, total_cents, customer, seller_name, tenfront_sale_ref, job_id').order('created_at', { ascending: false }).limit(20)
    const ps = (data ?? []) as Pedido[]
    const ids = ps.map((p) => p.job_id).filter(Boolean) as string[]
    const { data: js } = ids.length ? await supabase.from('automation_jobs').select('id, status, result_summary').in('id', ids) : { data: [] }
    const m = new Map(((js ?? []) as { id: string; status: string; result_summary: string | null }[]).map((j) => [j.id, j]))
    setPedidos(ps.map((p) => ({ ...p, job_status: p.job_id ? m.get(p.job_id)?.status : undefined, job_resumo: p.job_id ? m.get(p.job_id)?.result_summary : null })))
  }, [])

  useEffect(() => {
    if (!supabase) return
    void (async () => {
      const { data } = await supabase!.from('stores').select('id, code, name').eq('active', true).neq('code', 'cd').order('name')
      const ss = (data ?? []) as Store[]
      setStores(ss)
      setStoreId((c) => c || ss.find((s) => s.name === profile?.store_name)?.id || ss[0]?.id || '')
      const { data: v } = await supabase!.functions.invoke('tenfront', { body: { acao: 'vendedores' } })
      if (v?.ok) setVendedores(v.vendedores)
    })()
    void loadPedidos()
  }, [profile?.store_name, loadPedidos])

  async function buscar(e?: FormEvent, termo?: string) {
    e?.preventDefault()
    const q = (termo ?? busca).trim()
    if (!supabase || q.length < 2) return
    setBuscando(true)
    const { data } = await supabase.functions.invoke('tenfront', { body: { acao: 'estoque', busca: q } })
    setAchados(data?.ok ? (data.itens as Achado[]) : [])
    setBuscando(false)
  }
  // Vindo da simulação, já procura o aparelho; quem vende escolhe a unidade (IMEI).
  useEffect(() => { if (sim?.busca) void buscar(undefined, sim.busca) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Desconto que leva o preço do estoque ao valor combinado na simulação.
  function descontoDaSimulacao(preco_cents: number) {
    if (!sim || itens.length) return ''
    const dif = preco_cents - Math.round((sim.valorAparelho - sim.descontoVista) * 100)
    return sim.valorAparelho > 0 && dif > 0 ? reais(dif / 100) : ''
  }
  const daLoja = (achados ?? []).filter((a) => a.codigo === store?.code && (a.preco_varejo_cents ?? 0) > 0)

  const totalItens = itens.reduce((t, i) => t + i.valor_cents - num(i.desconto), 0)
  const totalTroca = trocas.reduce((t, x) => t + num(x.proposta), 0)
  const saldo = Math.max(0, totalItens - totalTroca)
  const pago = pags.reduce((t, p) => t + num(p.valor), 0)
  const falta = saldo - pago

  const problemas = useMemo(() => {
    const p: string[] = []
    if (!/^\d{11}(\d{3})?$/.test(doc.replace(/\D/g, ''))) p.push('CPF ou CNPJ do cliente')
    if (verTodas && !vendedor) p.push('vendedor')
    if (!itens.length) p.push('pelo menos um produto')
    if (trocas.some((t) => !t.produto.trim() || !num(t.proposta))) p.push('produto e valor de cada troca')
    if (pags.some((x) => x.forma === 'Cartão' && (!x.maquina || !x.bandeira || !x.parcelas))) p.push('máquina, bandeira e parcelas do cartão')
    if (falta !== 0) p.push(falta > 0 ? `pagamento (faltam ${brl(falta)})` : `pagamento (sobram ${brl(-falta)})`)
    return p
  }, [doc, verTodas, vendedor, itens, trocas, pags, falta])

  async function enviar() {
    if (!supabase || !store || problemas.length) return
    setEnviando(true); setMsg(null)
    const { data: pedido, error } = await supabase.rpc('criar_pedido_venda', { p: {
      store_id: store.id,
      seller_name: vendedor || null,
      customer: { documento: doc.replace(/\D/g, ''), nome: nome.trim() || undefined },
      items: itens.map((i) => ({ nome: i.nome, imei: i.imei, sku: i.sku, valor_cents: i.valor_cents, desconto_cents: num(i.desconto) })),
      trades: trocas.map((t) => ({ produto: t.produto.trim(), imei: t.imei.replace(/\D/g, '') || null, cor: t.cor.trim() || null, categoria: 'Seminovo', estoque: 'Loja', avarias: t.avarias, proposta_cents: num(t.proposta) })),
      payment: pags.map((p) => ({ forma: p.forma, valor_cents: num(p.valor), ...(p.forma === 'Cartão' ? { maquina: p.maquina, bandeira: p.bandeira, parcelas: p.parcelas } : {}) })),
      notes: obs,
    } })
    setEnviando(false)
    if (error) { setMsg({ tone: 'danger', text: error.message }); return }
    if (sim) {
      await supabase.from('simulations').update({ sale_request_id: (pedido as { id: string }).id }).eq('id', sim.id)
      navigate('.', { replace: true, state: null })
    }
    setMsg({ tone: 'success', text: 'Venda enviada. Depois da aprovação, o robô lança no Tenfront.' })
    setItens([]); setTrocas([]); setPags([]); setDoc(''); setNome(''); setObs(''); setAchados(null); setBusca('')
    void loadPedidos()
  }

  return (
    <>
      <PageHeader title="Central de vendas" subtitle="Monte o atendimento; depois da aprovação o robô lança no Tenfront" />
      {msg && <div className="mb-4"><Alert tone={msg.tone} title={msg.text} /></div>}
      {sim && (
        <div className="mb-4">
          <Alert tone={sim.sale_request_id ? 'warning' : 'info'} title={sim.sale_request_id ? 'Esta simulação já gerou um pedido. Confira antes de enviar outro.' : `Simulação de ${sim.customer_name}`}>
            <p>Combinado: {[...sim.quote.itens.map((i) => `${i.nome} por ${formatBRL(i.valor)}`), ...sim.quote.pagamentos.map(textoPagamento)].join('; ')}.</p>
            {sim.quote.troca?.avarias.some((a) => !AVARIAS.includes(a)) && <p>Avarias sem opção igual aqui: {sim.quote.troca.avarias.filter((a) => !AVARIAS.includes(a)).join(', ')}.</p>}
            <p>Escolha os produtos no estoque e complete CPF{sim.quote.troca ? ', IMEI da troca' : ''}{sim.pagamentos.some((p) => p.tipo === 'cartao') ? ', máquina e bandeira' : ''}.{sim.pagamentos.some((p) => p.tipo === 'vista') && ' O pagamento à vista entrou como Pix; troque se for dinheiro.'}</p>
          </Alert>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="grid gap-4">
          <Card className="p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium">Loja
                <select className={selectCls} value={storeId} onChange={(e) => { setStoreId(e.target.value); setVendedor(''); setItens([]) }}>
                  {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              {verTodas && (
                <label className="flex flex-col gap-1.5 text-sm font-medium">Vendedor (como no Tenfront)
                  <select className={selectCls} value={vendedor} onChange={(e) => setVendedor(e.target.value)}>
                    <option value="">Escolha…</option>
                    {(vendedores[store?.code ?? ''] ?? []).map((v) => <option key={v}>{v}</option>)}
                  </select>
                </label>
              )}
              <Input id="doc" label="CPF ou CNPJ do cliente" inputMode="numeric" value={doc} onChange={(e) => setDoc(e.target.value)} hint="O cliente precisa estar cadastrado no Tenfront." />
              <Input id="nome" label="Nome do cliente (opcional)" value={nome} onChange={(e) => setNome(e.target.value)} />
            </div>
          </Card>

          <Card>
            <CardHeader title="Troca" subtitle="Aparelho que o cliente entrega (opcional)" action={<Button size="sm" variant="secondary" onClick={() => setTrocas((t) => [...t, { key: uid(), produto: '', imei: '', cor: '', avarias: [], proposta: '' }])}><Plus className="size-4" />Troca</Button>} />
            <div className="grid gap-3 p-5 pt-3">
              {trocas.length === 0 && <p className="text-sm text-muted">Sem troca.</p>}
              {trocas.map((t) => {
                const set = (p: Partial<Troca>) => setTrocas((ts) => ts.map((x) => (x.key === t.key ? { ...x, ...p } : x)))
                return (
                  <div key={t.key} className="rounded-xl border border-line p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input id={`tp-${t.key}`} label="Produto (nome ou SKU no Tenfront)" value={t.produto} onChange={(e) => set({ produto: e.target.value })} placeholder="Ex.: iPhone 13 128GB" />
                      <Input id={`ti-${t.key}`} label="IMEI" inputMode="numeric" value={t.imei} onChange={(e) => set({ imei: e.target.value })} />
                      <Input id={`tc-${t.key}`} label="Cor (opcional)" value={t.cor} onChange={(e) => set({ cor: e.target.value })} />
                      <Input id={`tv-${t.key}`} label="Valor pago na troca (R$)" inputMode="decimal" value={t.proposta} onChange={(e) => set({ proposta: e.target.value })} />
                    </div>
                    <LeitorCodigo className="mt-2" onCodigo={(c) => set({ imei: c.replace(/\D/g, '').length === 15 ? c.replace(/\D/g, '') : t.imei })}
                      onEtiqueta={(e) => set({ produto: t.produto || [e.modelo, e.memoria].filter(Boolean).join(' '), cor: t.cor || e.cor || '' })} />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {AVARIAS.map((a) => (
                        <button key={a} type="button" onClick={() => set({ avarias: t.avarias.includes(a) ? t.avarias.filter((x) => x !== a) : [...t.avarias, a] })}
                          className={cn('rounded-full border px-2.5 py-1 text-xs', t.avarias.includes(a) ? 'border-warning bg-warning/15 text-ink' : 'border-line text-muted')}>{a}</button>
                      ))}
                    </div>
                    <button type="button" className="mt-2 text-xs text-danger" onClick={() => setTrocas((ts) => ts.filter((x) => x.key !== t.key))}>Remover troca</button>
                  </div>
                )
              })}
            </div>
          </Card>

          <Card>
            <CardHeader title="Produtos" subtitle={`Estoque da loja ${store?.name ?? ''} no Tenfront`} />
            <form onSubmit={buscar} className="flex gap-2 px-5 pt-3">
              <div className="flex-1"><Input id="busca" placeholder="Nome, SKU ou IMEI" value={busca} onChange={(e) => setBusca(e.target.value)} autoComplete="off" /></div>
              <Button type="submit" loading={buscando} disabled={busca.trim().length < 2}><Search className="size-4" />Buscar</Button>
            </form>
            <LeitorCodigo className="px-5 pt-3" onCodigo={(c) => { setBusca(c); void buscar(undefined, c) }} />
            <div className="grid gap-2 p-5 pt-3">
              {buscando && <Skeleton className="h-16" />}
              {!buscando && achados && daLoja.length === 0 && <p className="text-sm text-muted">Nada com preço nesta loja.</p>}
              {!buscando && daLoja.slice(0, 15).map((a, i) => (
                <button key={i} type="button" className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2 text-left text-sm hover:bg-ink/5"
                  onClick={() => setItens((its) => (a.imei && its.some((x) => x.imei === a.imei) ? its : [...its, { key: uid(), nome: [a.produto, a.memoria, a.cor].filter(Boolean).join(' · '), imei: a.imei, sku: a.imei ? null : a.sku, valor_cents: a.preco_varejo_cents!, desconto: descontoDaSimulacao(a.preco_varejo_cents!) }]))}>
                  <span><span className="font-medium text-ink">{a.produto}</span> <span className="text-muted">{[a.memoria, a.cor].filter(Boolean).join(' · ')}</span><br /><span className="text-xs text-muted">{a.imei ? `IMEI ${a.imei}` : `SKU ${a.sku ?? '—'} · ${a.quantidade} em estoque`}</span></span>
                  <span className="tabular font-semibold">{brl(a.preco_varejo_cents!)}</span>
                </button>
              ))}
              {itens.length > 0 && <div className="mt-2 text-xs font-medium uppercase text-muted">Na venda</div>}
              {itens.map((i) => (
                <div key={i.key} className="flex flex-wrap items-center gap-2 rounded-xl bg-ink/5 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1"><div className="font-medium text-ink">{i.nome}</div><div className="text-xs text-muted">{i.imei ? `IMEI ${i.imei}` : `SKU ${i.sku}`} · {brl(i.valor_cents)}</div></div>
                  <input className="h-9 w-28 rounded-lg border border-line bg-surface px-2 text-sm" placeholder="Desconto R$" inputMode="decimal" value={i.desconto} onChange={(e) => setItens((its) => its.map((x) => (x.key === i.key ? { ...x, desconto: e.target.value } : x)))} />
                  <button type="button" aria-label="Remover" onClick={() => setItens((its) => its.filter((x) => x.key !== i.key))}><Trash2 className="size-4 text-muted" /></button>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Pagamento" action={<div className="flex gap-1.5">{(['Pix', 'Dinheiro', 'Cartão', 'TED'] as const).map((f) => <Button key={f} size="sm" variant="secondary" onClick={() => setPags((p) => [...p, { key: uid(), forma: f, valor: falta > 0 ? (falta / 100).toFixed(2).replace('.', ',') : '', maquina: '', bandeira: '', parcelas: '' }])}>{f}</Button>)}</div>} />
            <div className="grid gap-2 p-5 pt-3">
              {pags.length === 0 && <p className="text-sm text-muted">Adicione as formas de pagamento até fechar o saldo.</p>}
              {pags.map((p) => {
                const set = (x: Partial<Pag>) => setPags((ps) => ps.map((y) => (y.key === p.key ? { ...y, ...x } : y)))
                return (
                  <div key={p.key} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-[110px_1fr_1fr_1fr_1fr_auto] sm:items-end">
                    <div className="text-sm font-medium">{p.forma}</div>
                    <Input id={`pv-${p.key}`} label="Valor (R$)" inputMode="decimal" value={p.valor} onChange={(e) => set({ valor: e.target.value })} />
                    {p.forma === 'Cartão' ? <>
                      <select className={selectCls} value={p.maquina} onChange={(e) => set({ maquina: e.target.value })}><option value="">Máquina</option>{MAQUINAS.map((m) => <option key={m}>{m}</option>)}</select>
                      <select className={selectCls} value={p.bandeira} onChange={(e) => set({ bandeira: e.target.value })}><option value="">Bandeira</option>{BANDEIRAS.map((m) => <option key={m}>{m}</option>)}</select>
                      <select className={selectCls} value={p.parcelas} onChange={(e) => set({ parcelas: e.target.value })}><option value="">Parcelas</option>{PARCELAS.map((m) => <option key={m}>{m}</option>)}</select>
                    </> : <><span /><span /><span /></>}
                    <button type="button" aria-label="Remover" className="h-11" onClick={() => setPags((ps) => ps.filter((x) => x.key !== p.key))}><Trash2 className="size-4 text-muted" /></button>
                  </div>
                )
              })}
              <Input id="obs" label="Observação interna (opcional)" value={obs} onChange={(e) => setObs(e.target.value)} />
            </div>
          </Card>
        </div>

        <div className="grid content-start gap-4">
          <Card className="p-5 lg:sticky lg:top-4">
            <div className="grid gap-1 text-sm">
              <div className="flex justify-between"><span className="text-muted">Produtos</span><span className="tabular">{brl(totalItens)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Troca</span><span className="tabular">− {brl(totalTroca)}</span></div>
              <div className="flex justify-between text-[17px] font-bold"><span>Saldo</span><span className="tabular">{brl(saldo)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Pago</span><span className="tabular">{brl(pago)}</span></div>
              <div className={cn('flex justify-between font-semibold', falta === 0 ? 'text-success' : 'text-warning')}><span>{falta >= 0 ? 'Falta' : 'Sobra'}</span><span className="tabular">{brl(Math.abs(falta))}</span></div>
            </div>
            {problemas.length > 0 && <p className="mt-3 text-xs text-muted">Falta: {problemas.join(', ')}.</p>}
            <Button className="mt-4 w-full" onClick={() => void enviar()} loading={enviando} disabled={problemas.length > 0}><Send className="size-4" />Enviar para aprovação</Button>
            <p className="mt-2 text-xs text-muted">Nada vai para o Tenfront antes da aprovação. A venda só conta como lançada quando aparece na API do Tenfront.</p>
          </Card>

          <Card>
            <CardHeader title="Últimos pedidos" />
            <div className="grid gap-2 p-5 pt-3">
              {!pedidos && <Skeleton className="h-16" />}
              {pedidos?.length === 0 && <p className="text-sm text-muted">Nenhum pedido ainda.</p>}
              {pedidos?.map((p) => {
                const st = JOB[p.job_status ?? ''] ?? { label: p.status, tone: 'neutral' as const }
                return (
                  <div key={p.id} className="rounded-xl border border-line px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2"><span className="tabular font-semibold">{brl(p.total_cents)}</span><Badge tone={st.tone}>{st.label}</Badge></div>
                    <div className="text-xs text-muted">{formatDateTime(p.created_at)} · {p.seller_name ?? '—'} · cliente {p.customer?.nome ?? p.customer?.documento}{p.tenfront_sale_ref ? ` · atendimento ${p.tenfront_sale_ref}` : ''}</div>
                    {p.job_resumo && <div className="mt-1 text-xs text-muted">{p.job_resumo}</div>}
                  </div>
                )
              })}
            </div>
          </Card>
        </div>
      </div>
    </>
  )
}
