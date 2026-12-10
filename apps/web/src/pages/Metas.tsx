import { useCallback, useEffect, useMemo, useState } from 'react'
import { Database, Pencil, RefreshCw, Target } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatBRL, formatNumber, formatPercent, formatTime } from '@/lib/format'
import { cents } from '@/lib/tenfront'
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Input, PageHeader, Skeleton } from '@/components/ui'
import { cn } from '@/lib/utils'

const CATS = [
  { key: 'aparelhos', label: 'Aparelhos', emoji: '📱' },
  { key: 'acessorios', label: 'Acessórios', emoji: '🎧' },
  { key: 'servicos', label: 'Serviços', emoji: '🧰' },
] as const
type Cat = (typeof CATS)[number]['key']
type Acc = { qtd: number; receita_cents: number }
type Realizado = {
  ok: true
  atualizado_em: string
  mes: string
  hoje: string
  erros: string[]
  por_loja: Record<string, { nome: string; cat: Record<string, Acc> }>
  por_vendedor: { id: string; nome: string; loja: string; cat: Record<string, Acc> }[]
}
type Store = { id: string; code: string; name: string }
type Goal = { store_id: string; category: Cat; target_qty: number; target_revenue: number }
type Settings = { bronze_pct: number; prata_pct: number; diamante_pct: number }

const LEVELS = [
  { key: 'diamante', label: 'Diamante', emoji: '💎', tone: 'info' as const },
  { key: 'gold', label: 'Gold', emoji: '🥇', tone: 'warning' as const },
  { key: 'prata', label: 'Prata', emoji: '🥈', tone: 'neutral' as const },
  { key: 'bronze', label: 'Bronze', emoji: '🥉', tone: 'neutral' as const },
]

function nivel(pct: number, s: Settings) {
  if (pct >= s.diamante_pct / 100) return LEVELS[0]
  if (pct >= 1) return LEVELS[1]
  if (pct >= s.prata_pct / 100) return LEVELS[2]
  if (pct >= s.bronze_pct / 100) return LEVELS[3]
  return null
}

// Próximo nível e quanto falta (em reais) para chegar nele.
function proximo(realizado: number, meta: number, s: Settings) {
  const degraus = [
    { label: 'Bronze', v: (meta * s.bronze_pct) / 100 },
    { label: 'Prata', v: (meta * s.prata_pct) / 100 },
    { label: 'Gold', v: meta },
    { label: 'Diamante', v: (meta * s.diamante_pct) / 100 },
  ]
  return degraus.find((d) => d.v > realizado) ?? null
}

function diasDoMes(mes: string, hoje: string) {
  const [y, m] = mes.split('-').map(Number)
  const total = new Date(y, m, 0).getDate()
  const passados = Number(hoje.slice(8, 10))
  return { total, passados }
}

function GoalBar({ realizado, meta, s }: { realizado: number; meta: number; s: Settings }) {
  const max = (meta * s.diamante_pct) / 100
  const pct = max > 0 ? Math.min(realizado / max, 1) : 0
  const marks = [s.bronze_pct, s.prata_pct, 100].map((p) => p / s.diamante_pct)
  return (
    <div className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-ink/8" role="progressbar" aria-valuenow={Math.round((realizado / (meta || 1)) * 100)} aria-valuemin={0} aria-valuemax={s.diamante_pct}>
      <div className="h-full rounded-full bg-primary" style={{ width: `${pct * 100}%` }} />
      {marks.map((m, i) => <span key={i} className="absolute top-0 h-full w-px bg-surface/80" style={{ left: `${m * 100}%` }} />)}
    </div>
  )
}

function CatCard({ cat, real, goal, s, ritmo }: { cat: (typeof CATS)[number]; real: Acc; goal?: Goal; s: Settings; ritmo: number }) {
  const r = cents(real.receita_cents)
  const meta = goal?.target_revenue ?? 0
  const pct = meta > 0 ? r / meta : 0
  const lv = meta > 0 ? nivel(pct, s) : null
  const prox = meta > 0 ? proximo(r, meta, s) : null
  const projecao = ritmo > 0 ? r / ritmo : r
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">{cat.emoji} {cat.label}</p>
        {lv ? <Badge tone={lv.tone}>{lv.emoji} {lv.label}</Badge> : meta > 0 ? <Badge>Abaixo do bronze</Badge> : <Badge>Sem meta</Badge>}
      </div>
      <p className="tabular mt-2 text-[22px] font-bold leading-tight">{formatBRL(r)}</p>
      <p className="tabular text-sm text-muted">
        {meta > 0 ? <>de {formatBRL(meta)} · {formatPercent(pct)}</> : 'meta do mês não cadastrada'}
        {' · '}{formatNumber(real.qtd)}{goal?.target_qty ? ` de ${formatNumber(goal.target_qty)}` : ''} un.
      </p>
      {meta > 0 && <GoalBar realizado={r} meta={meta} s={s} />}
      {meta > 0 && (
        <p className="mt-2 text-xs text-muted">
          {prox ? <>Faltam <b className="tabular text-ink">{formatBRL(prox.v - r)}</b> para o {prox.label}</> : 'Diamante atingido'}
          {' · '}projeção do mês {formatBRL(projecao)} (estimativa)
        </p>
      )}
    </div>
  )
}

function EditGoals({ store, goals, mes, onSaved }: { store: Store; goals: Goal[]; mes: string; onSaved: () => void }) {
  const [vals, setVals] = useState(() => Object.fromEntries(CATS.map((c) => {
    const g = goals.find((x) => x.store_id === store.id && x.category === c.key)
    return [c.key, { qtd: String(g?.target_qty ?? ''), receita: String(g?.target_revenue ?? '') }]
  })) as Record<Cat, { qtd: string; receita: string }>)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function save() {
    if (!supabase) return
    setSaving(true); setErr(null)
    const rows = CATS.map((c) => ({
      store_id: store.id, month: mes, category: c.key,
      target_qty: Math.max(0, Math.round(Number(vals[c.key].qtd.replace(',', '.')) || 0)),
      target_revenue: Math.max(0, Number(vals[c.key].receita.replace(/\./g, '').replace(',', '.')) || 0),
      updated_at: new Date().toISOString(),
    }))
    const { error } = await supabase.from('store_goals').upsert(rows, { onConflict: 'store_id,month,category' })
    setSaving(false)
    if (error) setErr('Não foi possível salvar: ' + error.message)
    else onSaved()
  }
  return (
    <div className="mt-3 grid gap-3 rounded-2xl bg-bg p-4">
      <p className="text-sm font-semibold">Meta gold de {store.name} no mês</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {CATS.map((c) => (
          <div key={c.key} className="grid gap-2">
            <p className="text-sm">{c.emoji} {c.label}</p>
            <Input id={`r-${store.id}-${c.key}`} label="Receita (R$)" inputMode="decimal" value={vals[c.key].receita} onChange={(e) => setVals({ ...vals, [c.key]: { ...vals[c.key], receita: e.target.value } })} />
            <Input id={`q-${store.id}-${c.key}`} label="Quantidade" inputMode="numeric" value={vals[c.key].qtd} onChange={(e) => setVals({ ...vals, [c.key]: { ...vals[c.key], qtd: e.target.value } })} />
          </div>
        ))}
      </div>
      {err && <Alert tone="danger" title={err} />}
      <div><Button onClick={save} loading={saving}>Salvar metas</Button></div>
    </div>
  )
}

function EditLevels({ s, orgSettings, onSaved }: { s: Settings; orgSettings: boolean; onSaved: () => void }) {
  const [v, setV] = useState({ b: String(s.bronze_pct), p: String(s.prata_pct), d: String(s.diamante_pct) })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function save() {
    if (!supabase || !orgSettings) return
    setSaving(true); setErr(null)
    const { error } = await supabase.from('goal_settings').update({
      bronze_pct: Number(v.b.replace(',', '.')), prata_pct: Number(v.p.replace(',', '.')), diamante_pct: Number(v.d.replace(',', '.')), updated_at: new Date().toISOString(),
    }).not('organization_id', 'is', null)
    setSaving(false)
    if (error) setErr(error.message); else onSaved()
  }
  return (
    <Card className="p-5">
      <p className="font-semibold">Níveis da meta</p>
      <p className="text-sm text-muted">Percentual da meta gold que libera cada nível. Gold é sempre 100%.</p>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <Input id="lv-b" label="🥉 Bronze (%)" inputMode="decimal" value={v.b} onChange={(e) => setV({ ...v, b: e.target.value })} />
        <Input id="lv-p" label="🥈 Prata (%)" inputMode="decimal" value={v.p} onChange={(e) => setV({ ...v, p: e.target.value })} />
        <Input id="lv-d" label="💎 Diamante (%)" inputMode="decimal" value={v.d} onChange={(e) => setV({ ...v, d: e.target.value })} />
      </div>
      {err && <div className="mt-3"><Alert tone="danger" title={err} /></div>}
      <Button className="mt-3" variant="secondary" onClick={save} loading={saving}>Salvar níveis</Button>
    </Card>
  )
}

export function Metas() {
  const { can } = useAuth()
  const gerir = can('metas.gerir')
  const [stores, setStores] = useState<Store[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [real, setReal] = useState<Realizado | { ok: false; message: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!supabase) return
    setLoading(true)
    const [{ data: r, error }, st, gs] = await Promise.all([
      supabase.functions.invoke('tenfront', { body: { acao: 'metas' } }),
      supabase.from('stores').select('id, code, name').eq('active', true).order('name'),
      supabase.from('goal_settings').select('bronze_pct, prata_pct, diamante_pct').limit(1).maybeSingle(),
    ])
    const res = error ? { ok: false as const, message: 'Não foi possível ler as vendas do Tenfront agora.' } : (r as Realizado | { ok: false; message: string })
    setReal(res)
    setStores((st.data ?? []) as Store[])
    setSettings(gs.data ? { bronze_pct: Number(gs.data.bronze_pct), prata_pct: Number(gs.data.prata_pct), diamante_pct: Number(gs.data.diamante_pct) } : { bronze_pct: 80, prata_pct: 90, diamante_pct: 120 })
    const mes = res.ok ? res.mes : new Date().toISOString().slice(0, 8) + '01'
    const { data: g } = await supabase.from('store_goals').select('store_id, category, target_qty, target_revenue').eq('month', mes)
    setGoals(((g ?? []) as Goal[]).map((x) => ({ ...x, target_revenue: Number(x.target_revenue) })))
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  const mesLabel = useMemo(() => real?.ok ? new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(real.mes + 'T12:00:00')) : '', [real])

  if (!real || !settings) return <><PageHeader title="Metas" subtitle="Metas por loja, categoria e vendedor" /><Skeleton className="h-72" /></>
  if (!real.ok) return <><PageHeader title="Metas" /><Alert tone="warning" title={real.message} /></>

  const { total, passados } = diasDoMes(real.mes, real.hoje)
  const ritmo = passados / total
  const lojasComVenda = stores.filter((s) => real.por_loja[s.code] || goals.some((g) => g.store_id === s.id))
  const vazio = { qtd: 0, receita_cents: 0 }

  return (
    <>
      <PageHeader
        title="Metas"
        subtitle={<>Meta gold de {mesLabel} · {passados} de {total} dias</>}
        actions={<Button variant="secondary" onClick={load} loading={loading}><RefreshCw className="size-4" aria-hidden />Atualizar</Button>}
      />
      {real.erros.length > 0 && <div className="mb-3"><Alert tone="warning" title="Algumas lojas não responderam; o realizado está incompleto.">{real.erros.join(' · ')}</Alert></div>}
      {goals.length === 0 && (
        <div className="mb-3"><Alert tone="info" title={gerir ? 'Cadastre a meta gold de cada loja em "Editar metas" para ver os níveis.' : 'As metas deste mês ainda não foram cadastradas.'} /></div>
      )}

      <div className="grid gap-4">
        {lojasComVenda.length === 0 && <Card><EmptyState icon={Target} title="Sem vendas e sem metas neste mês" /></Card>}
        {lojasComVenda.map((s) => {
          const L = real.por_loja[s.code]
          const vendedores = real.por_vendedor.filter((v) => v.loja === s.code).sort((a, b) => (b.cat.aparelhos.receita_cents + b.cat.acessorios.receita_cents) - (a.cat.aparelhos.receita_cents + a.cat.acessorios.receita_cents))
          return (
            <Card key={s.id} className="p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[17px] font-semibold">{s.name}</p>
                {gerir && <Button size="sm" variant="secondary" onClick={() => setEditing(editing === s.id ? null : s.id)}><Pencil className="size-4" aria-hidden />Editar metas</Button>}
              </div>
              {editing === s.id && <EditGoals store={s} goals={goals} mes={real.mes} onSaved={() => { setEditing(null); void load() }} />}
              <div className="mt-3 grid gap-3 lg:grid-cols-3">
                {CATS.map((c) => <CatCard key={c.key} cat={c} real={L?.cat[c.key] ?? vazio} goal={goals.find((g) => g.store_id === s.id && g.category === c.key)} s={settings} ritmo={ritmo} />)}
              </div>
              {vendedores.length > 0 && (
                <div className="mt-4">
                  <CardHeader title="Vendedores" subtitle="Realizado no mês" />
                  <ul className="divide-y divide-line">
                    {vendedores.map((v, i) => (
                      <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <span className="min-w-0 truncate"><span className="tabular mr-2 text-muted">{i + 1}º</span>{v.nome}</span>
                        <span className="tabular flex gap-3">
                          <span>📱 {formatBRL(cents(v.cat.aparelhos.receita_cents))} <span className="text-muted">({v.cat.aparelhos.qtd})</span></span>
                          <span className={cn(v.cat.acessorios.receita_cents === 0 && 'text-muted')}>🎧 {formatBRL(cents(v.cat.acessorios.receita_cents))}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )
        })}
        {gerir && <EditLevels s={settings} orgSettings onSaved={load} />}
      </div>

      <p className="mt-6 flex items-center gap-1.5 text-xs text-muted">
        <Database className="size-3.5" aria-hidden />
        Realizado: Tenfront (valor de venda de cada item, atendimentos concluídos) · lido às {formatTime(real.atualizado_em)}. Projeção é estimativa pelo ritmo do mês.
      </p>
    </>
  )
}
