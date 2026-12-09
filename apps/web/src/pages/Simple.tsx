import { useEffect, useState } from 'react'
import { Bell, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/format'
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui'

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
