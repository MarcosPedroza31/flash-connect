import { useEffect, useMemo, useState } from 'react'
import { Activity, CheckCircle2, Clock3, Cpu, Pause, Play, ShieldAlert, XCircle } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { demoAgent, demoJobs } from '@/lib/demo-data'
import { formatDateTime, formatTime } from '@/lib/format'
import { Alert, Badge, Button, Card, CardHeader, DemoBadge, EmptyState, PageHeader, Skeleton, Stat } from '@/components/ui'
import { cn } from '@/lib/utils'

export const JOB_STATUS = {
  pendente: { label: 'Pendente', tone: 'neutral' as const },
  na_fila: { label: 'Na fila', tone: 'neutral' as const },
  em_execucao: { label: 'Em execução', tone: 'info' as const },
  aguardando_aprovacao: { label: 'Aguardando aprovação', tone: 'warning' as const },
  aguardando_verificacao: { label: 'Aguardando verificação', tone: 'info' as const },
  concluida: { label: 'Concluída', tone: 'success' as const },
  falhou: { label: 'Falhou', tone: 'danger' as const },
  cancelada: { label: 'Cancelada', tone: 'neutral' as const },
  resultado_incerto: { label: 'Resultado incerto', tone: 'warning' as const },
}
type JobStatus = keyof typeof JOB_STATUS

const JOB_TYPES: Record<string, string> = {
  lancar_venda_tenfront: 'Lançar venda no Tenfront',
  lancar_entrada_tenfront: 'Lançar entrada de produtos no Tenfront',
  sincronizar_facilist: 'Atualizar distribuição (Facilist)',
}

type Job = { id: string; tipo: string; status: JobStatus; prioridade: number; responsavel: string; criado_em: string; tentativas: number; resultado: string | null }
type Agent = { nome: string; online: boolean; ultimoSinal: string | null; versao: string | null; paused?: boolean }

const FILTERS: { id: string; label: string; match: (s: JobStatus) => boolean }[] = [
  { id: 'todas', label: 'Todas', match: () => true },
  { id: 'ativas', label: 'Em andamento', match: (s) => ['pendente', 'na_fila', 'em_execucao', 'aguardando_verificacao'].includes(s) },
  { id: 'atencao', label: 'Precisam de você', match: (s) => ['aguardando_aprovacao', 'resultado_incerto', 'falhou'].includes(s) },
  { id: 'fim', label: 'Concluídas', match: (s) => ['concluida', 'cancelada'].includes(s) },
]

export function Automacao() {
  const { demo, can } = useAuth()
  const [jobs, setJobs] = useState<Job[] | null>(demo ? (demoJobs as Job[]) : null)
  const [agent, setAgent] = useState<Agent | null>(demo ? demoAgent : null)
  const [filter, setFilter] = useState('todas')
  const [paused, setPaused] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    if (demo || !supabase) return
    const load = async () => {
      const [{ data: j }, { data: a }] = await Promise.all([
        supabase!.from('v_automation_jobs').select('*').order('created_at', { ascending: false }).limit(100),
        supabase!.from('automation_agents').select('name, last_heartbeat_at, version, paused').order('last_heartbeat_at', { ascending: false }).limit(1),
      ])
      setJobs((j ?? []).map((r) => ({ id: r.id, tipo: r.job_type, status: r.status, prioridade: r.priority, responsavel: r.requested_by_name ?? '—', criado_em: r.created_at, tentativas: r.attempts, resultado: r.result_summary })))
      const ag = a?.[0]
      setAgent(ag ? { nome: ag.name, online: !!ag.last_heartbeat_at && Date.now() - Date.parse(ag.last_heartbeat_at) < 120_000, ultimoSinal: ag.last_heartbeat_at, versao: ag.version, paused: ag.paused } : { nome: 'Nenhum agente registrado', online: false, ultimoSinal: null, versao: null })
      setPaused(!!ag?.paused)
    }
    void load()
    const ch = supabase.channel('jobs').on('postgres_changes', { event: '*', schema: 'public', table: 'automation_jobs' }, () => void load()).subscribe()
    return () => { void supabase!.removeChannel(ch) }
  }, [demo])

  const shown = useMemo(() => (jobs ?? []).filter((j) => FILTERS.find((f) => f.id === filter)!.match(j.status)), [jobs, filter])

  const act = async (job: Job, action: 'aprovar' | 'cancelar' | 'verificar') => {
    setMsg(null)
    if (demo || !supabase) {
      const next: Record<typeof action, JobStatus> = { aprovar: 'na_fila', cancelar: 'cancelada', verificar: 'aguardando_verificacao' }
      setJobs((js) => js!.map((j) => (j.id === job.id ? { ...j, status: next[action] } : j)))
      return
    }
    const { error } = await supabase.rpc('automation_job_action', { p_job_id: job.id, p_action: action })
    if (error) setMsg(error.message.includes('permiss') ? 'Sem permissão para esta ação.' : 'Ação não permitida no estado atual da tarefa.')
  }

  const togglePause = async () => {
    if (!demo && supabase) {
      const { error } = await supabase.rpc('automation_set_paused', { p_paused: !paused })
      if (error) { setMsg('Sem permissão para pausar automações.'); return }
    }
    setPaused(!paused)
  }

  const canControl = can('automacao.aprovar')
  const counts = (jobs ?? []).reduce<Record<string, number>>((acc, j) => ({ ...acc, [j.status]: (acc[j.status] ?? 0) + 1 }), {})

  return (
    <>
      <PageHeader
        title="Central de automação"
        subtitle="Mac Mini, Flash Connect Agent e fila de tarefas"
        actions={<>
          {demo && <DemoBadge />}
          {canControl && <Button variant={paused ? 'primary' : 'secondary'} size="sm" onClick={() => void togglePause()}>{paused ? <><Play className="size-4" /> Reativar automações</> : <><Pause className="size-4" /> Pausar automações</>}</Button>}
        </>}
      />
      {msg && <div className="mb-3"><Alert tone="danger" title={msg} /></div>}
      {paused && <div className="mb-3"><Alert tone="warning" title="Automações pausadas">Novas tarefas ficam na fila até você reativar.</Alert></div>}

      {!agent ? <Skeleton className="h-28" /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="col-span-2 flex items-center gap-4 p-5">
            <div className={cn('grid size-12 place-items-center rounded-2xl', agent.online ? 'bg-success/12' : 'bg-danger/12')}>
              <Cpu className={cn('size-6', agent.online ? 'text-success' : 'text-danger')} aria-hidden />
            </div>
            <div className="min-w-0">
              <p className="font-semibold">{agent.nome}</p>
              <p className="text-sm text-muted">
                {agent.online ? 'Online' : 'Offline'}
                {agent.ultimoSinal && ` · último sinal ${formatTime(agent.ultimoSinal)}`}
                {agent.versao && ` · v${agent.versao}`}
              </p>
            </div>
            <Badge tone={agent.online ? 'success' : 'danger'} className="ml-auto">{agent.online ? 'Disponível' : 'Indisponível'}</Badge>
          </Card>
          <Stat label="Em andamento" value={(counts.em_execucao ?? 0) + (counts.na_fila ?? 0) + (counts.pendente ?? 0)} />
          <Stat label="Precisam de atenção" value={(counts.aguardando_aprovacao ?? 0) + (counts.resultado_incerto ?? 0) + (counts.falhou ?? 0)} />
        </div>
      )}

      <Card className="mt-3">
        <CardHeader title="Fila de tarefas" subtitle="Cada tarefa tem identificador único e chave de idempotência; vendas com resultado incerto são conferidas antes de qualquer nova tentativa." />
        <div className="flex gap-2 overflow-x-auto px-5 pt-4">
          {FILTERS.map((f) => (
            <button key={f.id} onClick={() => setFilter(f.id)} className={cn('h-9 shrink-0 rounded-full px-4 text-sm font-semibold', filter === f.id ? 'bg-ink text-bg' : 'bg-ink/6 text-ink')}>{f.label}</button>
          ))}
        </div>
        {!jobs ? <div className="p-5"><Skeleton className="h-40" /></div> : shown.length === 0 ? (
          <EmptyState icon={Activity} title="Nenhuma tarefa aqui" description={demo ? undefined : 'As tarefas aparecem quando vendas forem registradas ou sincronizações agendadas.'} />
        ) : (
          <ul className="divide-y divide-line px-5 py-2">
            {shown.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 py-4">
                <div className="grid size-10 place-items-center rounded-xl bg-ink/5">
                  {j.status === 'concluida' ? <CheckCircle2 className="size-5 text-success" /> : j.status === 'falhou' ? <XCircle className="size-5 text-danger" /> : ['resultado_incerto', 'aguardando_aprovacao'].includes(j.status) ? <ShieldAlert className="size-5 text-warning" /> : <Clock3 className="size-5 text-info" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{JOB_TYPES[j.tipo] ?? j.tipo} <span className="font-mono text-xs text-muted">{j.id}</span></p>
                  <p className="text-sm text-muted">{j.responsavel} · {formatDateTime(j.criado_em)} · {j.tentativas} tentativa(s) · prioridade {j.prioridade}</p>
                  {j.resultado && <p className="mt-0.5 text-sm">{j.resultado}</p>}
                </div>
                <Badge tone={JOB_STATUS[j.status].tone}>{JOB_STATUS[j.status].label}</Badge>
                {canControl && (
                  <div className="flex gap-2">
                    {j.status === 'aguardando_aprovacao' && <Button size="sm" onClick={() => void act(j, 'aprovar')}>Aprovar</Button>}
                    {j.status === 'resultado_incerto' && <Button size="sm" variant="secondary" onClick={() => void act(j, 'verificar')}>Conferir no Tenfront</Button>}
                    {['pendente', 'na_fila', 'aguardando_aprovacao'].includes(j.status) && <Button size="sm" variant="ghost" onClick={() => void act(j, 'cancelar')}>Cancelar</Button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
