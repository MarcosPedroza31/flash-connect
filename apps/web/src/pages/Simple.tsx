import { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff, BellRing, Share, ShieldCheck, SquarePlus } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/format'
import { Alert, Button, Card, CardHeader, EmptyState, PageHeader, Skeleton, Switch } from '@/components/ui'
import { ativar, desativar, enviarTeste, estadoAtual, lerPrefs, salvarPrefs, PREFS_PADRAO, type EstadoPush, type PrefsPush, type TipoPush } from '@/lib/push'

const TIPOS: { id: TipoPush; nome: string; desc: string; grupo: 'vendas' | 'financeiro' }[] = [
  { id: 'vendas', nome: 'Cada venda', desc: 'Loja, valor, vendedor e produtos, assim que a venda é concluída no Tenfront.', grupo: 'vendas' },
  { id: 'resumo_vendas', nome: 'Resumo do dia às 20h', desc: 'Total vendido hoje em cada loja.', grupo: 'vendas' },
  { id: 'caixa', nome: 'Fechamento de caixa', desc: 'Caixa fechado no Tenfront e envelope lançado no Pedroza Gestão.', grupo: 'financeiro' },
  { id: 'contas', nome: 'Contas do dia às 8h', desc: 'A pagar hoje e vencidas (Pedroza Gestão) e a receber hoje (Tenfront).', grupo: 'financeiro' },
]
const LOJAS = [{ id: 'jeq', nome: 'Jequié' }, { id: 'alv', nome: 'Alves Pereira' }, { id: 'ipi', nome: 'Ipiaú' }]

function PushCard() {
  const { profile, can, demo } = useAuth()
  const [estado, setEstado] = useState<EstadoPush | null>(null)
  const [endpoint, setEndpoint] = useState<string | null>(null)
  const [prefs, setPrefs] = useState<PrefsPush>(PREFS_PADRAO)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null)

  const exec = can('dashboard.executivo')
  const verVendas = exec || can('vendas.ver_todas')
  const verFin = exec || can('financeiro.ver')
  const tipos = TIPOS.filter((t) => (t.grupo === 'vendas' ? verVendas : verFin))

  const carregar = useCallback(async () => {
    const { estado, sub } = await estadoAtual()
    setEstado(estado); setEndpoint(sub?.endpoint ?? null)
    if (sub) setPrefs(await lerPrefs(sub.endpoint))
  }, [])
  useEffect(() => { void carregar() }, [carregar])

  if (demo || !profile) return null
  if (!tipos.length) return null

  const ligar = async () => {
    setBusy(true); setMsg(null)
    const r = await ativar(profile.id)
    setMsg(r.ok ? { tone: 'success', text: 'Pronto! Este aparelho vai receber as notificações.' } : { tone: 'warning', text: r.message ?? 'Não foi possível ativar.' })
    await carregar(); setBusy(false)
  }
  const desligar = async () => { setBusy(true); await desativar(); await carregar(); setMsg(null); setBusy(false) }
  const teste = async () => { setBusy(true); setMsg({ tone: 'success', text: await enviarTeste() }); setBusy(false) }
  const mudar = (p: PrefsPush) => { setPrefs(p); if (endpoint) void salvarPrefs(endpoint, p) }
  const toggleTipo = (t: TipoPush, on: boolean) => mudar({ ...prefs, tipos: on ? [...new Set([...prefs.tipos, t])] : prefs.tipos.filter((x) => x !== t) })
  const toggleLoja = (l: string) => {
    const todas = prefs.lojas.length === 0
    const atual = todas ? LOJAS.map((x) => x.id) : prefs.lojas
    let prox = atual.includes(l) ? atual.filter((x) => x !== l) : [...atual, l]
    if (prox.length === 0 || prox.length === LOJAS.length) prox = []
    mudar({ ...prefs, lojas: prox })
  }

  return (
    <Card className="mb-4">
      <CardHeader title="Notificações no celular" subtitle="Avisos na tela do iPhone, mesmo com o app fechado" />
      <div className="space-y-4 px-5 pb-5">
        {estado === null && <Skeleton className="h-11" />}
        {estado === 'instalar' && (
          <Alert tone="info" title="Primeiro, instale o app na Tela de Início">
            No Safari, toque em <Share className="inline size-4" /> Compartilhar e depois em <SquarePlus className="inline size-4" /> Adicionar à Tela de Início. Abra o Flash Connect pelo ícone e volte aqui. Precisa do iOS 16.4 ou mais novo.
          </Alert>
        )}
        {estado === 'app_nativo' && <Alert tone="info" title="Notificações chegam numa próxima versão do app">Por enquanto, para receber avisos, use também o atalho do Flash Connect na Tela de Início (Safari › Compartilhar › Adicionar à Tela de Início).</Alert>}
        {estado === 'sem_suporte' && <Alert tone="warning" title="Este navegador não recebe notificações">No iPhone, use o app instalado na Tela de Início (iOS 16.4+).</Alert>}
        {estado === 'bloqueado' && <Alert tone="warning" title="Notificações bloqueadas">Libere em Ajustes › Notificações › Flash Connect e volte aqui.</Alert>}
        {estado === 'desativado' && <Button className="w-full" onClick={() => void ligar()} loading={busy}><BellRing className="size-4" />Ativar notificações neste aparelho</Button>}
        {estado === 'ativado' && (
          <>
            <ul className="divide-y divide-line">
              {tipos.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-4 py-3">
                  <div><p className="font-medium text-ink">{t.nome}</p><p className="text-sm text-muted">{t.desc}</p></div>
                  <Switch label={t.nome} checked={prefs.tipos.includes(t.id)} onChange={(v) => toggleTipo(t.id, v)} />
                </li>
              ))}
            </ul>
            <div>
              <p className="mb-2 text-sm font-medium text-ink">Lojas</p>
              <div className="flex flex-wrap gap-2">
                {LOJAS.map((l) => {
                  const on = prefs.lojas.length === 0 || prefs.lojas.includes(l.id)
                  return <button key={l.id} type="button" onClick={() => toggleLoja(l.id)} className={on ? 'rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-primary-ink' : 'rounded-full border border-line px-3 py-1.5 text-sm text-muted'}>{l.nome}</button>
                })}
              </div>
              <p className="mt-1 text-xs text-muted">Vale para vendas e fechamentos. Os resumos do dia trazem todas as lojas.</p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => void teste()} loading={busy}><Bell className="size-4" />Enviar teste</Button>
              <Button variant="ghost" onClick={() => void desligar()} disabled={busy}><BellOff className="size-4" />Desativar</Button>
            </div>
          </>
        )}
        {msg && <Alert tone={msg.tone} title={msg.text} />}
      </div>
    </Card>
  )
}

export function Notificacoes() {
  const { demo } = useAuth()
  const [rows, setRows] = useState<{ id: string; title: string; body: string | null; created_at: string; read_at: string | null }[] | null>(demo ? [] : null)
  useEffect(() => {
    if (demo || !supabase) return
    supabase.from('notifications').select('id, title, body, created_at, read_at').order('created_at', { ascending: false }).limit(50).then(({ data }) => setRows(data ?? []))
  }, [demo])
  return (
    <>
      <PageHeader title="Notificações" subtitle="Vendas, metas, cobranças, integrações e aprovações" />
      <PushCard />
      <Card>
        {!rows ? <div className="p-5"><Skeleton className="h-32" /></div> : rows.length === 0 ? <EmptyState icon={Bell} title="Nenhuma notificação" description="Você será avisado aqui sobre vendas confirmadas, falhas e aprovações pendentes." /> : (
          <ul className="divide-y divide-line px-5 py-2">
            {rows.map((n) => (
              <li key={n.id} className="py-3">
                <p className={n.read_at ? 'text-ink' : 'font-semibold text-ink'}>{n.title}</p>
                {n.body && <p className="text-sm text-muted">{n.body}</p>}
                <p className="text-xs text-muted">{formatDateTime(n.created_at)}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

export function Auditoria() {
  const { demo, can } = useAuth()
  const [rows, setRows] = useState<{ id: number; created_at: string; actor_name: string | null; action: string; target: string | null; result: string | null }[] | null>(demo ? [] : null)
  useEffect(() => {
    if (demo || !supabase) return
    supabase.from('v_audit_logs').select('*').order('created_at', { ascending: false }).limit(100).then(({ data }) => setRows(data ?? []))
  }, [demo])
  if (!can('auditoria.ver')) return <Card><EmptyState icon={ShieldCheck} title="Sem acesso à auditoria" /></Card>
  return (
    <>
      <PageHeader title="Auditoria" subtitle="Registros protegidos contra alteração. Senhas e dados sensíveis não são gravados." />
      <Card>
        {!rows ? <div className="p-5"><Skeleton className="h-32" /></div> : rows.length === 0 ? <EmptyState icon={ShieldCheck} title="Nenhum registro ainda" description={demo ? 'No modo demonstração nada é registrado.' : undefined} /> : (
          <div className="overflow-x-auto p-2">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-muted"><tr><th className="px-3 py-2 font-medium">Quando</th><th className="px-3 py-2 font-medium">Quem</th><th className="px-3 py-2 font-medium">Ação</th><th className="px-3 py-2 font-medium">Alvo</th><th className="px-3 py-2 font-medium">Resultado</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}><td className="tabular px-3 py-2.5">{formatDateTime(r.created_at)}</td><td className="px-3 py-2.5">{r.actor_name ?? 'Sistema'}</td><td className="px-3 py-2.5 font-mono text-xs">{r.action}</td><td className="px-3 py-2.5">{r.target ?? '—'}</td><td className="px-3 py-2.5">{r.result ?? '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
