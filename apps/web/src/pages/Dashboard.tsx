import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, ArrowRight, Database, ScanLine, ShoppingBag } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { formatBRL, formatDateTime, formatNumber, formatPercent } from '@/lib/format'
import { demoAlerts, demoByStore, demoExecutive, demoSalesByDay, demoSeller, DEMO_UPDATED_AT } from '@/lib/demo-data'
import { Alert, Badge, Button, Card, CardHeader, DemoBadge, EmptyState, PageHeader, Skeleton, Stat } from '@/components/ui'
import { cn } from '@/lib/utils'

const PERIODS = ['Hoje', 'Semana', 'Mês'] as const

function SourceLine({ demo }: { demo: boolean }) {
  return (
    <p className="mt-6 flex items-center gap-1.5 text-xs text-muted">
      <Database className="size-3.5" aria-hidden />
      {demo
        ? `Origem: dados de demonstração · gerados em ${formatDateTime(DEMO_UPDATED_AT)}`
        : 'Origem: Tenfront (vendas) e Pedroza Gestão (financeiro) · aguardando a primeira sincronização'}
    </p>
  )
}

function NotConnected() {
  return (
    <Card>
      <EmptyState
        icon={Database}
        title="Indicadores aguardando as integrações"
        description="Os números aparecem aqui depois que o Tenfront e o Pedroza Gestão forem conectados na Central de integrações. Nada é estimado ou inventado enquanto isso."
        action={<Link to="/integracoes"><Button variant="secondary">Abrir integrações</Button></Link>}
      />
    </Card>
  )
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-line bg-surface px-3 py-2 text-sm shadow-lg">
      <p className="text-muted">{label}</p>
      <p className="tabular font-semibold">{formatBRL(payload[0].value)}</p>
    </div>
  )
}

export function ExecutiveDashboard() {
  const { demo } = useAuth()
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>('Mês')
  const d = demoExecutive
  const fat = period === 'Hoje' ? d.faturamentoHoje : period === 'Semana' ? d.faturamentoSemana : d.faturamentoMes
  const metaPct = d.faturamentoMes / d.metaMes

  return (
    <>
      <PageHeader
        title="Como está a Flashop"
        subtitle="Visão executiva de vendas, metas, atendimento e financeiro"
        actions={
          <div className="flex items-center gap-2">
            {demo && <DemoBadge />}
            <div role="tablist" aria-label="Período" className="flex rounded-xl bg-ink/6 p-1">
              {PERIODS.map((p) => (
                <button key={p} role="tab" aria-selected={period === p} onClick={() => setPeriod(p)}
                  className={cn('h-8 rounded-lg px-3 text-sm font-semibold', period === p ? 'bg-surface text-ink shadow-sm' : 'text-muted')}>{p}</button>
              ))}
            </div>
          </div>
        }
      />
      {!demo ? <NotConnected /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label={`Faturamento · ${period.toLowerCase()}`} value={formatBRL(fat)} trend={{ value: '8,2% vs. anterior', up: true }} />
            <Stat label="Ticket médio" value={formatBRL(d.ticketMedio)} hint={`${formatNumber(d.vendasMes)} vendas no mês`} />
            <Stat label="Margem bruta" value={formatPercent(d.margemBruta)} hint="sobre a receita" />
            <Stat label="Conversão do atendimento" value={formatPercent(d.conversao)} hint={`${formatNumber(d.atendimentosMes)} atendimentos`} />
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Faturamento por dia" subtitle="Dezembro" />
              <div className="h-64 px-2 pb-4 pt-2">
                <ResponsiveContainer>
                  <AreaChart data={demoSalesByDay} margin={{ left: 8, right: 16, top: 8 }}>
                    <defs>
                      <linearGradient id="fcArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--fc-primary)" stopOpacity={0.28} />
                        <stop offset="100%" stopColor="var(--fc-primary)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--fc-border)" />
                    <XAxis dataKey="dia" tickLine={false} axisLine={false} tick={{ fill: 'var(--fc-muted)', fontSize: 12 }} />
                    <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: 'var(--fc-muted)', fontSize: 12 }} tickFormatter={(v) => `${Math.round(v / 1000)} mil`} />
                    <Tooltip content={<ChartTooltip />} />
                    <Area type="monotone" dataKey="valor" stroke="var(--fc-primary)" strokeWidth={2.5} fill="url(#fcArea)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card className="p-5">
              <p className="text-sm text-muted">Meta do mês</p>
              <p className="tabular mt-1 text-[26px] font-bold">{formatPercent(metaPct)}</p>
              <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-ink/8" role="progressbar" aria-valuenow={Math.round(metaPct * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(metaPct, 1) * 100}%` }} />
              </div>
              <dl className="mt-4 grid gap-2 text-sm">
                <div className="flex justify-between"><dt className="text-muted">Realizado</dt><dd className="tabular font-semibold">{formatBRL(d.faturamentoMes)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Meta</dt><dd className="tabular font-semibold">{formatBRL(d.metaMes)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Falta</dt><dd className="tabular font-semibold">{formatBRL(d.metaMes - d.faturamentoMes)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Ritmo necessário/dia</dt><dd className="tabular font-semibold">{formatBRL((d.metaMes - d.faturamentoMes) / 22)}</dd></div>
              </dl>
              <Badge tone="neutral" className="mt-4">Projeção é estimativa, não fato</Badge>
            </Card>
          </div>

          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <Card>
              <CardHeader title="Faturamento por loja" subtitle="Mês" />
              <div className="h-52 px-2 pb-4 pt-2">
                <ResponsiveContainer>
                  <BarChart data={demoByStore} layout="vertical" margin={{ left: 8, right: 24 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="loja" tickLine={false} axisLine={false} width={64} tick={{ fill: 'var(--fc-text)', fontSize: 13 }} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: 'transparent' }} />
                    <Bar dataKey="valor" fill="var(--fc-primary)" radius={[0, 8, 8, 0]} barSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Comissões previstas" value={formatBRL(d.comissoesPrevistas)} />
              <Stat label="Contas a receber" value={formatBRL(d.contasReceber)} />
              <Stat label="Inadimplência" value={formatPercent(d.inadimplencia)} />
              <Stat label="Pré-vendas abertas" value={formatNumber(d.prevendasAbertas)} hint={`${d.comprasPendentes} compras pendentes`} />
            </div>
            <Card>
              <CardHeader title="Alertas operacionais" />
              <ul className="grid gap-2 p-5 pt-3">
                {demoAlerts.map((a) => (
                  <li key={a.id} className="flex items-start gap-2.5 rounded-xl bg-bg p-3 text-sm">
                    <AlertTriangle className={cn('mt-0.5 size-4 shrink-0', a.tone === 'danger' ? 'text-danger' : a.tone === 'warning' ? 'text-warning' : 'text-info')} aria-hidden />
                    {a.text}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
      <SourceLine demo={demo} />
    </>
  )
}

const SALE_STATUS = {
  concluida: { label: 'Confirmada no Tenfront', tone: 'success' as const },
  aguardando_verificacao: { label: 'Conferindo', tone: 'info' as const },
  na_fila: { label: 'Na fila', tone: 'warning' as const },
}

export function SellerDashboard() {
  const { demo, profile } = useAuth()
  const s = demoSeller
  const pct = s.vendidoMes / s.metaMes
  const first = useMemo(() => (profile?.full_name ?? '').split(' ')[0], [profile])
  return (
    <>
      <PageHeader title={`Olá, ${first}`} subtitle="Seu desempenho e atalhos do dia" actions={demo ? <DemoBadge /> : undefined} />
      <div className="grid grid-cols-2 gap-3">
        <Link to="/vendas" className="flex h-24 flex-col justify-between rounded-2xl bg-primary p-4 text-primary-ink shadow-lg shadow-primary/20 active:scale-[.99]">
          <ShoppingBag className="size-6" aria-hidden /><span className="text-[17px] font-semibold">Nova venda</span>
        </Link>
        <Link to="/scanner" className="flex h-24 flex-col justify-between rounded-2xl border border-line bg-surface p-4 active:scale-[.99]">
          <ScanLine className="size-6 text-primary" aria-hidden /><span className="text-[17px] font-semibold">Scanner</span>
        </Link>
      </div>
      {!demo ? <div className="mt-3"><NotConnected /></div> : (
        <>
          <Card className="mt-3 p-5">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-sm text-muted">Sua meta do mês</p>
                <p className="tabular mt-1 text-[28px] font-bold">{formatBRL(s.vendidoMes)}</p>
                <p className="text-sm text-muted">de {formatBRL(s.metaMes)}</p>
              </div>
              <p className="tabular text-[34px] font-bold text-primary">{Math.round(pct * 100)}%</p>
            </div>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-ink/8"><div className="h-full rounded-full bg-primary" style={{ width: `${pct * 100}%` }} /></div>
          </Card>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="col-span-2 sm:col-span-1"><Stat label="Comissão prevista" value={formatBRL(s.comissaoPrevista)} /></div>
            <Stat label="Vendas no mês" value={formatNumber(s.vendasMes)} />
            <Stat label="Ranking" value={`${s.posicaoRanking}º`} />
          </div>
          <Card className="mt-3">
            <CardHeader title="Suas vendas de hoje" action={<Link to="/vendas" className="flex items-center gap-1 text-sm font-semibold text-primary">Ver todas <ArrowRight className="size-4" /></Link>} />
            <ul className="divide-y divide-line px-5 pb-2 pt-2">
              {s.ultimasVendas.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{v.produto}</p>
                    <p className="tabular text-sm text-muted">{v.hora} · {formatBRL(v.valor)}</p>
                  </div>
                  <Badge tone={SALE_STATUS[v.status].tone}>{SALE_STATUS[v.status].label}</Badge>
                </li>
              ))}
            </ul>
          </Card>
          <Alert tone="info" title="Venda só conta como concluída depois da confirmação do Tenfront." />
        </>
      )}
      <SourceLine demo={demo} />
    </>
  )
}

export function DashboardSkeleton() {
  return (
    <div className="grid gap-3">
      <Skeleton className="h-10 w-64" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-72" />
    </div>
  )
}

export function Dashboard() {
  const { can } = useAuth()
  return can('dashboard.executivo') ? <ExecutiveDashboard /> : <SellerDashboard />
}
