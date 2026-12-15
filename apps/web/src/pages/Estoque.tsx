import { useMemo, useState, type FormEvent } from 'react'
import { Database, PackageSearch, Search } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { formatBRL, formatTime } from '@/lib/format'
import { cents } from '@/lib/tenfront'
import { Alert, Badge, Button, Card, EmptyState, Input, PageHeader, Skeleton } from '@/components/ui'
import { LeitorCodigo } from '@/components/LeitorCodigo'

type Item = {
  tipo: 'unidade' | 'saldo'
  loja: string
  local: string | null
  vendavel: boolean | null
  produto: string
  sku: string | null
  memoria: string | null
  cor: string | null
  imei: string | null
  numero_serie: string | null
  bateria_pct: number | null
  preco_varejo_cents: number | null
  preco_atacado_cents: number | null
  custo_cents?: number | null
  quantidade: number
}
type Resp = { ok: false; message: string } | { ok: true; busca: string; por_imei: boolean; atualizado_em: string; erros: string[]; itens: Item[] }

// Agrupa por produto + memória + cor; dentro, por loja.
function agrupar(itens: Item[]) {
  const m = new Map<string, { titulo: string; sub: string; itens: Item[] }>()
  for (const i of itens) {
    const k = [i.produto, i.memoria, i.cor].join('|')
    const g = m.get(k) ?? { titulo: i.produto, sub: [i.memoria, i.cor].filter(Boolean).join(' · '), itens: [] }
    g.itens.push(i); m.set(k, g)
  }
  return [...m.values()].sort((a, b) => a.titulo.localeCompare(b.titulo))
}

function faixa(vals: number[]) {
  const v = vals.filter((x) => x > 0)
  if (!v.length) return 'sem preço'
  const min = Math.min(...v), max = Math.max(...v)
  return min === max ? formatBRL(cents(min)) : `${formatBRL(cents(min))} a ${formatBRL(cents(max))}`
}

export function Estoque({ scanner = false }: { scanner?: boolean }) {
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<Resp | null>(null)

  async function buscar(e?: FormEvent, termo?: string) {
    e?.preventDefault()
    const t = (termo ?? q).trim()
    if (!supabase || t.length < 2) return
    setLoading(true)
    const { data, error } = await supabase.functions.invoke<Resp>('tenfront', { body: { acao: 'estoque', busca: t } })
    setData(error ? { ok: false, message: 'Não foi possível consultar o Tenfront agora. Tente de novo.' } : data)
    setLoading(false)
  }

  const grupos = useMemo(() => (data?.ok ? agrupar(data.itens) : []), [data])

  return (
    <>
      <PageHeader title={scanner ? 'Scanner' : 'Estoque e preços'} subtitle={scanner ? 'Escaneie o código ou fotografe a caixa: mostra estoque e preço em todas as lojas' : 'Busque por nome, SKU ou IMEI em todas as lojas'} />
      <LeitorCodigo className="mb-3" onCodigo={(c) => { setQ(c); void buscar(undefined, c) }} />
      <form onSubmit={buscar} className="flex gap-2">
        <div className="flex-1"><Input id="busca" placeholder="Ex.: iPhone 15, película, ou o IMEI" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" inputMode="search" /></div>
        <Button type="submit" loading={loading} disabled={q.trim().length < 2}><Search className="size-4" aria-hidden />Buscar</Button>
      </form>

      <div className="mt-4 grid gap-3">
        {loading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-28" />)}
        {!loading && data && !data.ok && <Alert tone="warning" title={data.message} />}
        {!loading && data?.ok && data.erros.length > 0 && <Alert tone="warning" title="Algumas lojas não responderam.">{data.erros.join(' · ')}</Alert>}
        {!loading && data?.ok && grupos.length === 0 && (
          <Card><EmptyState icon={PackageSearch} title="Nada encontrado" description={data.por_imei ? 'Nenhum aparelho com esse IMEI no estoque.' : 'Tente outro nome ou parte do nome.'} /></Card>
        )}
        {!loading && grupos.map((g) => {
          const lojas = [...new Set(g.itens.map((i) => i.loja))]
          const qtd = g.itens.reduce((t, i) => t + (i.quantidade ?? 1), 0)
          return (
            <Card key={g.titulo + g.sub} className="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold leading-tight">{g.titulo}</p>
                  {g.sub && <p className="text-sm text-muted">{g.sub}</p>}
                </div>
                <div className="text-right">
                  <p className="tabular font-bold">{faixa(g.itens.map((i) => i.preco_varejo_cents ?? 0))}</p>
                  <p className="text-xs text-muted">{qtd} em estoque</p>
                </div>
              </div>
              <ul className="mt-3 grid gap-1.5 text-sm">
                {lojas.map((l) => {
                  const its = g.itens.filter((i) => i.loja === l)
                  const n = its.reduce((t, i) => t + (i.quantidade ?? 1), 0)
                  const unidades = its.filter((i) => i.tipo === 'unidade')
                  return (
                    <li key={l} className="rounded-xl bg-bg px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{l}</span>
                        <span className="tabular">{n} un. · {faixa(its.map((i) => i.preco_varejo_cents ?? 0))}</span>
                      </div>
                      {unidades.length > 0 && unidades.length <= 6 && (
                        <ul className="mt-1 grid gap-0.5 text-xs text-muted">
                          {unidades.map((u, idx) => (
                            <li key={idx} className="tabular flex flex-wrap gap-x-2">
                              {u.imei && <span>IMEI {u.imei}</span>}
                              {!u.imei && u.numero_serie && <span>Série {u.numero_serie}</span>}
                              {u.bateria_pct != null && <span>bateria {u.bateria_pct}%</span>}
                              {u.local && <span>{u.local}</span>}
                              {u.vendavel === false && <Badge tone="warning">não vendável</Badge>}
                              {u.custo_cents != null && <span>custo {formatBRL(cents(u.custo_cents))}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>
            </Card>
          )
        })}
      </div>
      {data?.ok && (
        <p className="mt-6 flex items-center gap-1.5 text-xs text-muted">
          <Database className="size-3.5" aria-hidden />
          Origem: Tenfront (API oficial) · lido às {formatTime(data.atualizado_em)}
        </p>
      )}
    </>
  )
}
