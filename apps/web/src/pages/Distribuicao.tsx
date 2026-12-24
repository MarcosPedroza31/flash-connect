import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ChevronDown, Database, RefreshCw, Search, Truck } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatBRL, formatDateTime } from '@/lib/format'
import { cents } from '@/lib/tenfront'
import { Alert, Button, Card, DemoBadge, EmptyState, Input, PageHeader, Skeleton } from '@/components/ui'
import { cn } from '@/lib/utils'

// Preços da distribuição. O fornecedor só vem do banco para quem tem a permissão
// `distribuicao.fornecedor`; para os demais o campo nem chega ao aparelho.

type Oferta = { valor_cents: number; cotado_em: string; fornecedor?: string; local?: string | null; observacao?: string | null }
type Produto = {
  id: string; nome: string; categoria: string | null; subcategoria: string | null
  menor_cents: number; media_cents: number; menor_antes_cents: number | null; cotado_em: string; ofertas: Oferta[]
}
type Resp = { atualizado_em: string | null; ve_fornecedor: boolean; categorias: string[]; total: number; produtos: Produto[] }

const PAGINA = 60
const agora = new Date().toISOString()
const DEMO: Resp = {
  atualizado_em: agora, ve_fornecedor: false, categorias: ['IPHONE'], total: 1,
  produtos: [{
    id: 'demo', nome: 'APARELHO EXEMPLO 256GB PRETO', categoria: 'IPHONE', subcategoria: 'NOVO', menor_cents: 500000, media_cents: 510000,
    menor_antes_cents: 505000, cotado_em: agora, ofertas: [{ valor_cents: 500000, cotado_em: agora }, { valor_cents: 520000, cotado_em: agora }],
  }],
}

export function Distribuicao() {
  const { demo, can } = useAuth()
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState<{ busca: string; categoria: string | null; limite: number }>({ busca: '', categoria: null, limite: PAGINA })
  const [data, setData] = useState<Resp | null>(demo ? DEMO : null)
  const [loading, setLoading] = useState(!demo)
  const [erro, setErro] = useState(false)
  const [aberto, setAberto] = useState<string | null>(null)
  const [pedido, setPedido] = useState<{ ok: boolean; texto: string } | null>(null)

  useEffect(() => {
    if (demo || !supabase) return
    let vale = true
    setLoading(true)
    supabase.rpc('distribuicao_precos', { p_busca: filtro.busca || null, p_categoria: filtro.categoria, p_limite: filtro.limite }).then(({ data, error }) => {
      if (!vale) return
      setErro(Boolean(error))
      if (!error) setData(data as Resp)
      setLoading(false)
    })
    return () => { vale = false }
  }, [demo, filtro])

  const buscar = (e: FormEvent) => { e.preventDefault(); setFiltro((f) => ({ ...f, busca: q.trim(), limite: PAGINA })) }

  const pedirLeitura = useCallback(async () => {
    if (!supabase) return
    const { error } = await supabase.rpc('pedir_leitura_facilist')
    setPedido(error ? { ok: false, texto: 'Não foi possível pedir a leitura agora.' } : { ok: true, texto: 'Leitura pedida. O robô atualiza os preços quando chegar a vez dela na fila.' })
  }, [])

  return (
    <>
      <PageHeader
        title="Estoque da distribuição"
        subtitle="Menor preço de cada produto entre os distribuidores"
        actions={demo ? <DemoBadge /> : can('automacao.aprovar') && <Button variant="secondary" size="sm" onClick={pedirLeitura}><RefreshCw className="size-4" aria-hidden />Pedir leitura</Button>}
      />
      {pedido && <div className="mb-3"><Alert tone={pedido.ok ? 'success' : 'danger'} title={pedido.texto} /></div>}
      <form onSubmit={buscar} className="flex gap-2">
        <div className="flex-1"><Input id="busca-distribuicao" aria-label="Buscar produto" placeholder="Ex.: 18 pro max 256 preto" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" inputMode="search" /></div>
        <Button type="submit" loading={loading}><Search className="size-4" aria-hidden />Buscar</Button>
      </form>
      {data && data.categorias.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {[null, ...data.categorias].map((c) => (
            <button
              key={c ?? 'todas'} type="button" aria-pressed={filtro.categoria === c}
              onClick={() => setFiltro((f) => ({ ...f, categoria: c, limite: PAGINA }))}
              className={cn('h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium', filtro.categoria === c ? 'border-primary bg-primary text-primary-ink' : 'border-line bg-surface text-ink')}
            >{c ?? 'Todas'}</button>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-3">
        {erro && <Alert tone="warning" title="Não foi possível carregar os preços agora. Tente de novo." />}
        {loading && !data && [0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}
        {!erro && data && data.produtos.length === 0 && !loading && (
          <Card><EmptyState icon={Truck} title={data.atualizado_em ? 'Nada encontrado' : 'Ainda não há preços'} description={data.atualizado_em ? 'Tente outro nome ou parte do nome.' : 'Os preços aparecem aqui depois da primeira leitura do robô.'} /></Card>
        )}
        {data?.produtos.map((p) => {
          const dif = p.menor_antes_cents == null ? 0 : p.menor_cents - p.menor_antes_cents
          const abertoAqui = aberto === p.id
          return (
            <Card key={p.id} className="p-4">
              <button type="button" aria-expanded={abertoAqui} onClick={() => setAberto(abertoAqui ? null : p.id)} className="flex w-full items-start justify-between gap-3 text-left">
                <span className="min-w-0">
                  <span className="block font-semibold leading-tight">{p.nome}</span>
                  <span className="mt-0.5 block text-sm text-muted">{[p.categoria, p.subcategoria].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="tabular block font-bold">{formatBRL(cents(p.menor_cents))}</span>
                  {dif !== 0 && <span className={cn('tabular block text-xs font-semibold', dif > 0 ? 'text-danger' : 'text-success')}>{dif > 0 ? '▲' : '▼'} {formatBRL(cents(Math.abs(dif)))}</span>}
                  <span className="mt-0.5 flex items-center justify-end gap-1 text-xs text-muted">
                    {p.ofertas.length} {p.ofertas.length === 1 ? 'oferta' : 'ofertas'}
                    <ChevronDown className={cn('size-3.5 transition', abertoAqui && 'rotate-180')} aria-hidden />
                  </span>
                </span>
              </button>
              {abertoAqui && (
                <div className="mt-3 border-t border-line pt-3">
                  <p className="text-xs text-muted">Preço médio {formatBRL(cents(p.media_cents))}</p>
                  <ul className="mt-2 grid gap-1.5 text-sm">
                    {p.ofertas.map((o, i) => (
                      <li key={i} className="flex items-center justify-between gap-3 rounded-xl bg-bg px-3 py-2">
                        <span className="min-w-0">
                          <span className="block font-medium">{o.fornecedor ?? `Oferta ${i + 1}`}</span>
                          <span className="block text-xs text-muted">{[o.local, o.observacao, formatDateTime(o.cotado_em)].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="tabular shrink-0 font-semibold">{formatBRL(cents(o.valor_cents))}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )
        })}
        {data && data.total > data.produtos.length && (
          <Button variant="secondary" loading={loading} onClick={() => setFiltro((f) => ({ ...f, limite: f.limite + PAGINA }))} disabled={filtro.limite >= 300}>
            {filtro.limite >= 300 ? 'Use a busca para ver o restante' : `Mostrar mais (${data.total - data.produtos.length})`}
          </Button>
        )}
      </div>
      {data?.atualizado_em && (
        <p className="mt-6 flex items-center gap-1.5 text-xs text-muted">
          <Database className="size-3.5" aria-hidden />
          Origem: Facilist · lido em {formatDateTime(data.atualizado_em)}
        </p>
      )}
    </>
  )
}
