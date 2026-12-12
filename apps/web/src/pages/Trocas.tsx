import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Repeat } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { formatBRL, formatDate, formatTime } from '@/lib/format'
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Skeleton, Stat } from '@/components/ui'
import { cn } from '@/lib/utils'

// Conferência de trocas: cada aparelho recebido no mês (Tenfront, só leitura),
// comparado com a tabela de troca do Flash Connect. Nada é gravado nem lançado.

type Avaria = { nome: string; valor_desconto_cents: number | null }
type Troca = {
  id: string; loja: string; codigo: string; atendimento: number | null; data: string; modo: string | null; vendedor: string | null
  produto: string; memoria: string | null; cor: string | null; imei: string | null; bateria_pct: number | null
  pago_cents: number | null; avarias: Avaria[]
}
type Resp = { ok: false; message: string } | { ok: true; escopo: string; atualizado_em: string; mes: string; erros: string[]; trocas: Troca[] }
type Trade = { model: string; storage: string; min_value: number; max_value: number; damages: Record<string, number> | null }
type Damage = { name: string; kind: 'fixo' | 'pct'; value: number }
type Regras = { trades: Trade[]; damages: Damage[]; bonusPct: Record<string, number> }

const round2 = (v: number) => Math.round(v * 100) / 100
// "iPhone 11 Pro Max - 256GB" e "17 PRO MAX" + "256 GB" viram "11promax256gb" / "17promax256gb".
const chave = (s: string) => s.toLowerCase().replace(/iphone/g, '').replace(/\bpro ma\b/g, 'pro max').replace(/[^a-z0-9]/g, '')

type Status = 'acima' | 'sem_avaria_barato' | 'fora_tabela' | 'sem_valor' | 'ok'
const STATUS: Record<Status, { label: string; tone: 'danger' | 'warning' | 'neutral' | 'success' }> = {
  acima: { label: 'Pago acima do máximo', tone: 'danger' },
  sem_avaria_barato: { label: 'Abaixo do mínimo sem avaria', tone: 'warning' },
  fora_tabela: { label: 'Modelo fora da tabela', tone: 'neutral' },
  sem_valor: { label: 'Pagamento sem valor', tone: 'neutral' },
  ok: { label: 'Dentro da tabela', tone: 'success' },
}

function avaliar(t: Troca, r: Regras) {
  const pago = t.pago_cents == null ? null : t.pago_cents / 100
  const k = chave(`${t.produto} ${t.memoria ?? ''}`)
  const trade = r.trades.find((x) => chave(`${x.model} ${x.storage}`) === k) ?? null
  const bonusPct = r.bonusPct[t.codigo] ?? 0
  if (!trade) return { pago, trade, min: null, max: null, desconto: 0, semValor: [] as string[], economia: 0, bonus: 0, bonusPct, status: (pago == null ? 'sem_valor' : 'fora_tabela') as Status }
  // Valor de cada avaria registrada: o do modelo na tabela; sem ele, o padrão da avaria.
  const semValor: string[] = []
  const desc = (base: number) => t.avarias.reduce((s, a) => {
    const doModelo = trade.damages?.[a.nome]
    if (doModelo != null) return s + Number(doModelo)
    const pad = r.damages.find((d) => d.name.toLowerCase() === a.nome.toLowerCase())
    if (!pad || !pad.value) { if (!semValor.includes(a.nome)) semValor.push(a.nome); return s }
    return s + (pad.kind === 'fixo' ? pad.value : (base * pad.value) / 100)
  }, 0)
  const min = Math.max(0, round2(trade.min_value - desc(trade.min_value)))
  const max = Math.max(min, round2(trade.max_value - desc(trade.max_value)))
  const economia = pago == null ? 0 : Math.max(0, round2(max - pago))
  const bonus = round2((economia * bonusPct) / 100)
  let status: Status = 'ok'
  if (pago == null) status = 'sem_valor'
  else if (pago > max) status = 'acima'
  else if (t.avarias.length === 0 && pago < min) status = 'sem_avaria_barato'
  return { pago, trade, min, max, desconto: round2(trade.max_value - max), semValor, economia, bonus, bonusPct, status }
}

export function Trocas() {
  const [data, setData] = useState<Resp | null>(null)
  const [regras, setRegras] = useState<Regras | null>(null)
  const [loading, setLoading] = useState(false)
  const [loja, setLoja] = useState('todas')
  const [filtro, setFiltro] = useState<'todas' | 'alertas'>('todas')

  const load = useCallback(async () => {
    if (!supabase) return
    setLoading(true)
    const [res, s, cr, tp, dm] = await Promise.all([
      supabase.functions.invoke<Resp>('tenfront', { body: { acao: 'trocas' } }),
      supabase.from('stores').select('id, code'),
      supabase.from('commission_rules').select('store_id, compra_usado_pct'),
      supabase.from('trade_in_prices').select('model, storage, min_value, max_value, damages').eq('active', true),
      supabase.from('trade_in_damages').select('name, kind, value').eq('active', true),
    ])
    setData(res.error ? { ok: false, message: 'Não foi possível ler o Tenfront agora. Tente de novo em instantes.' } : res.data)
    const code = Object.fromEntries(((s.data ?? []) as { id: string; code: string }[]).map((x) => [x.id, x.code]))
    setRegras({
      trades: ((tp.data ?? []) as Trade[]).map((x) => ({ ...x, min_value: Number(x.min_value), max_value: Number(x.max_value) })),
      damages: ((dm.data ?? []) as Damage[]).map((x) => ({ ...x, value: Number(x.value) })),
      bonusPct: Object.fromEntries(((cr.data ?? []) as { store_id: string; compra_usado_pct: number }[]).map((x) => [code[x.store_id], Number(x.compra_usado_pct)])),
    })
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const linhas = useMemo(() => {
    if (!data?.ok || !regras) return []
    return data.trocas.map((t) => ({ t, a: avaliar(t, regras) }))
  }, [data, regras])
  const lojas = useMemo(() => [...new Map(linhas.map((l) => [l.t.codigo, l.t.loja])).entries()], [linhas])
  const visiveis = linhas.filter((l) => (loja === 'todas' || l.t.codigo === loja) && (filtro === 'todas' || (l.a.status !== 'ok')))
  const tot = {
    qtd: visiveis.length,
    pago: visiveis.reduce((s, l) => s + (l.a.pago ?? 0), 0),
    bonus: visiveis.reduce((s, l) => s + l.a.bonus, 0),
    alertas: visiveis.filter((l) => l.a.status === 'acima' || l.a.status === 'sem_avaria_barato').length,
    semAvaria: visiveis.filter((l) => l.t.avarias.length === 0).length,
  }

  return (
    <>
      <PageHeader
        title="Conferência de trocas"
        subtitle={data?.ok ? `Aparelhos recebidos desde ${formatDate(data.mes + 'T12:00:00')} · Tenfront às ${formatTime(data.atualizado_em)}` : 'Aparelhos recebidos no mês, comparados com a tabela de troca'}
        actions={<Button variant="secondary" onClick={() => void load()} loading={loading}><RefreshCw className="size-4" aria-hidden />Atualizar</Button>}
      />

      {loading && !data && <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24" />)}</div>}
      {data && !data.ok && <Alert tone="warning" title={data.message} />}
      {data?.ok && data.erros.length > 0 && <Alert tone="warning" title="Algumas lojas não responderam.">{data.erros.join(' · ')}</Alert>}

      {data?.ok && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Trocas" value={tot.qtd} hint={`${tot.semAvaria} sem avaria registrada`} />
            <Stat label="Total pago" value={formatBRL(tot.pago)} />
            <Stat label="Bônus de troca" value={formatBRL(tot.bonus)} hint="% da economia abaixo do máximo" />
            <Stat label="Para conferir" value={tot.alertas} hint="Acima do máximo ou barato sem avaria" />
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {[['todas', 'Todas as lojas'], ...lojas].map(([c, n]) => (
              <button key={c} onClick={() => setLoja(c)} className={cn('rounded-full border px-3 py-1.5 text-sm', loja === c ? 'border-primary bg-primary text-white' : 'border-line text-ink')}>{n}</button>
            ))}
            <span className="mx-1 w-px bg-line" />
            {([['todas', 'Todas'], ['alertas', 'Só alertas']] as const).map(([c, n]) => (
              <button key={c} onClick={() => setFiltro(c)} className={cn('rounded-full border px-3 py-1.5 text-sm', filtro === c ? 'border-ink bg-ink text-surface' : 'border-line text-ink')}>{n}</button>
            ))}
          </div>

          <div className="mt-4 grid gap-3">
            {visiveis.length === 0 && <Card><EmptyState icon={Repeat} title="Nenhuma troca aqui" description={filtro === 'alertas' ? 'Nenhum alerta com esse filtro.' : 'Nenhum aparelho recebido no mês.'} /></Card>}
            {visiveis.map(({ t, a }) => {
              const st = STATUS[a.status]
              return (
                <Card key={t.id} className="p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-ink">{t.produto}{t.memoria ? ` · ${t.memoria}` : ''}</div>
                      <div className="text-xs text-muted">
                        {t.loja} · atendimento {t.atendimento ?? 's/n'} · {formatDate(t.data + 'T12:00:00')}{t.vendedor ? ` · ${t.vendedor}` : ''}
                        {t.modo === 'compra_apenas' ? ' · compra' : ''}{t.imei ? ` · IMEI ${t.imei}` : ''}{t.bateria_pct != null ? ` · bateria ${t.bateria_pct}%` : ''}
                      </div>
                    </div>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                    <div><div className="text-xs text-muted">Pago</div><div className="tabular font-semibold">{a.pago == null ? '—' : formatBRL(a.pago)}</div></div>
                    <div><div className="text-xs text-muted">Faixa permitida</div><div className="tabular">{a.min == null ? '—' : `${formatBRL(a.min)} a ${formatBRL(a.max!)}`}</div></div>
                    <div><div className="text-xs text-muted">Economia</div><div className="tabular">{a.trade ? formatBRL(a.economia) : '—'}</div></div>
                    <div><div className="text-xs text-muted">Bônus ({String(a.bonusPct).replace('.', ',')}%)</div><div className="tabular text-success font-semibold">{a.trade ? formatBRL(a.bonus) : '—'}</div></div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted">Avarias no Tenfront:</span>
                    {t.avarias.length === 0 ? <span className="text-muted">nenhuma registrada</span> : t.avarias.map((v) => (
                      <span key={v.nome} className="rounded-full bg-ink/5 px-2 py-0.5 text-ink">{v.nome}{a.trade?.damages?.[v.nome] != null ? ` −${formatBRL(Number(a.trade.damages[v.nome]))}` : ''}</span>
                    ))}
                    {a.trade && a.desconto > 0 && <span className="text-muted">· máximo da tabela {formatBRL(a.trade.max_value)} menos {formatBRL(a.desconto)}</span>}
                  </div>
                  {a.semValor.length > 0 && <p className="mt-2 text-xs text-warning">Sem valor na tabela para: {a.semValor.join(', ')}. Cadastre em Comissões e regras para descontar.</p>}
                  {a.status === 'sem_avaria_barato' && <p className="mt-2 text-xs text-warning">Pago abaixo do mínimo de um aparelho perfeito e sem avaria registrada. Confira o aparelho: se tiver avaria, o bônus está inflado.</p>}
                </Card>
              )
            })}
          </div>
          <p className="mt-4 text-xs text-muted">Bônus = % de compra de usado da loja sobre a economia (máximo da tabela, já descontadas as avarias registradas, menos o valor pago). Avarias lançadas no aparelho depois da troca não aparecem aqui: a API do Tenfront não informa a data da avaria.</p>
        </>
      )}
    </>
  )
}
