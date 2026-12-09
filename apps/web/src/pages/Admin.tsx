import { useEffect, useState } from 'react'
import { Check, Minus, Palette as PaletteIcon, RotateCcw, Store, ToggleRight, UserCog, Users } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { useFlags } from '@/lib/flags'
import { supabase } from '@/lib/supabase'
import { DEFAULT_ROLES, PERMISSIONS, type Permission, type RoleKey } from '@/lib/permissions'
import { CATEGORY_ORDER, MODULES } from '@/modules/registry'
import { DEFAULT_PALETTE, useTheme, type Palette } from '@/design-system/theme'
import { demoEmployees, demoStores } from '@/lib/demo-data'
import { formatPercent } from '@/lib/format'
import { Alert, Badge, Button, Card, CardHeader, DemoBadge, EmptyState, PageHeader, Skeleton, Switch } from '@/components/ui'
import { cn } from '@/lib/utils'

const TABS = [
  { id: 'funcionarios', label: 'Funcionários', icon: Users },
  { id: 'cargos', label: 'Cargos e permissões', icon: UserCog },
  { id: 'lojas', label: 'Lojas', icon: Store },
  { id: 'funcionalidades', label: 'Funcionalidades', icon: ToggleRight },
  { id: 'identidade', label: 'Identidade visual', icon: PaletteIcon },
] as const
type TabId = (typeof TABS)[number]['id']

type Employee = { id: string; nome: string; email: string; cargo: string; loja: string | null; ativo: boolean; limiteDesconto: number }

function useEmployees() {
  const { demo } = useAuth()
  const [rows, setRows] = useState<Employee[] | null>(demo ? demoEmployees : null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (demo || !supabase) return
    supabase.from('v_employees').select('*').order('nome').then(({ data, error }) => {
      if (error) setError('Não foi possível carregar os funcionários.')
      setRows((data ?? []).map((r) => ({ id: r.id, nome: r.nome, email: r.email, cargo: r.role_key, loja: r.store_name, ativo: r.active, limiteDesconto: Number(r.discount_limit ?? 0) })))
    })
  }, [demo])
  return { rows, setRows, error }
}

function Funcionarios() {
  const { demo } = useAuth()
  const { rows, setRows, error } = useEmployees()
  if (error) return <Alert tone="danger" title={error} />
  if (!rows) return <Skeleton className="h-64" />
  const toggle = async (e: Employee) => {
    if (!demo && supabase) {
      const { error } = await supabase.from('employees').update({ active: !e.ativo }).eq('id', e.id)
      if (error) return alertFail()
    }
    setRows(rows.map((r) => (r.id === e.id ? { ...r, ativo: !r.ativo } : r)))
  }
  return (
    <Card>
      <CardHeader title="Funcionários" subtitle="Ative ou desative o acesso; cargo, loja e limite de desconto" action={demo ? <DemoBadge /> : undefined} />
      {rows.length === 0 ? <EmptyState title="Nenhum funcionário cadastrado" description="Convide a equipe pelo Supabase Auth e vincule cada pessoa a um cargo e uma loja." /> : (
        <div className="overflow-x-auto p-2">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-muted">
              <tr><th className="px-3 py-2 font-medium">Nome</th><th className="px-3 py-2 font-medium">Cargo</th><th className="px-3 py-2 font-medium">Loja</th><th className="px-3 py-2 font-medium">Desconto máx.</th><th className="px-3 py-2 font-medium">Ativo</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className="px-3 py-3"><p className="font-medium text-ink">{e.nome}</p><p className="text-xs text-muted">{e.email}</p></td>
                  <td className="px-3 py-3">{DEFAULT_ROLES[e.cargo as RoleKey]?.name ?? e.cargo}</td>
                  <td className="px-3 py-3">{e.loja ?? '—'}</td>
                  <td className="tabular px-3 py-3">{formatPercent(e.limiteDesconto)}</td>
                  <td className="px-3 py-3"><Switch checked={e.ativo} onChange={() => void toggle(e)} label={`Acesso de ${e.nome}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function alertFail() { window.dispatchEvent(new CustomEvent('fc-toast', { detail: { tone: 'danger', text: 'Sem permissão para esta alteração.' } })) }

function Cargos() {
  const roles = Object.keys(DEFAULT_ROLES) as RoleKey[]
  const perms = Object.keys(PERMISSIONS) as Permission[]
  return (
    <Card>
      <CardHeader title="Cargos e permissões" subtitle="Permissões padrão de cada cargo. Exceções por pessoa ficam no cadastro do funcionário." />
      <div className="overflow-x-auto p-2">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="sticky top-0 bg-surface text-muted">
            <tr><th className="px-3 py-2 font-medium">Permissão</th>{roles.map((r) => <th key={r} className="px-2 py-2 text-center font-medium">{DEFAULT_ROLES[r].name}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {perms.map((p) => (
              <tr key={p}>
                <td className="px-3 py-2.5"><p className="text-ink">{PERMISSIONS[p]}</p><p className="font-mono text-[11px] text-muted">{p}</p></td>
                {roles.map((r) => (
                  <td key={r} className="px-2 py-2.5 text-center">
                    {DEFAULT_ROLES[r].permissions.includes(p)
                      ? <Check className="mx-auto size-4 text-success" aria-label="Sim" />
                      : <Minus className="mx-auto size-4 text-muted/50" aria-label="Não" />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 pb-5 text-xs text-muted">Novos cargos (como Comprador personalizado) são criados na tabela de cargos; a edição pela tela entra na próxima entrega da Fase 1.</p>
    </Card>
  )
}

function Lojas() {
  const { demo } = useAuth()
  const [rows, setRows] = useState<{ id: string; nome: string; cidade: string | null; ativa: boolean }[] | null>(demo ? demoStores : null)
  useEffect(() => {
    if (demo || !supabase) return
    supabase.from('stores').select('id, name, city, active').order('name').then(({ data }) => setRows((data ?? []).map((s) => ({ id: s.id, nome: s.name, cidade: s.city, ativa: s.active }))))
  }, [demo])
  if (!rows) return <Skeleton className="h-48" />
  return (
    <Card>
      <CardHeader title="Lojas" action={demo ? <DemoBadge /> : undefined} />
      {rows.length === 0 ? <EmptyState title="Nenhuma loja cadastrada" /> : (
        <ul className="divide-y divide-line px-5 py-2">
          {rows.map((s) => (
            <li key={s.id} className="flex items-center justify-between py-3">
              <div><p className="font-medium">{s.nome}</p><p className="text-sm text-muted">{s.cidade ?? '—'}</p></div>
              <Badge tone={s.ativa ? 'success' : 'neutral'}>{s.ativa ? 'Ativa' : 'Inativa'}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function Funcionalidades() {
  const { flags, setFlag } = useFlags()
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <Card>
      <CardHeader title="Funcionalidades (feature flags)" subtitle="Liga ou desliga cada módulo para toda a empresa. Módulos de fases futuras mostram a tela 'em breve' mesmo ligados." />
      {msg && <div className="px-5 pt-3"><Alert tone="danger" title={msg} /></div>}
      <div className="p-5 pt-3">
        {CATEGORY_ORDER.map((cat) => {
          const mods = MODULES.filter((m) => m.category === cat)
          if (!mods.length) return null
          return (
            <div key={cat} className="mb-4">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{cat}</p>
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {mods.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <m.icon className="size-5 shrink-0 text-primary" aria-hidden />
                      <div className="min-w-0"><p className="truncate font-medium">{m.n}. {m.name}</p><p className="text-xs text-muted">Fase {m.phase}</p></div>
                    </div>
                    <Switch checked={!!flags[m.flag]} onChange={async (v) => setMsg(await setFlag(m.flag, v))} label={`Ativar ${m.name}`} />
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

const PALETTE_FIELDS: { key: keyof Palette; label: string }[] = [
  { key: 'primary', label: 'Laranja principal' },
  { key: 'bgLight', label: 'Fundo (claro)' },
  { key: 'surfaceLight', label: 'Cards (claro)' },
  { key: 'textLight', label: 'Texto (claro)' },
  { key: 'muted', label: 'Texto secundário' },
  { key: 'bgDark', label: 'Fundo (escuro)' },
  { key: 'surfaceDark', label: 'Cards (escuro)' },
]

function Identidade() {
  const { palette, setPalette, mode, setMode } = useTheme()
  return (
    <Card>
      <CardHeader title="Identidade visual" subtitle="As mudanças valem na hora. No ambiente conectado, ficam salvas em app_settings para toda a empresa." />
      <div className="grid gap-5 p-5">
        <div>
          <p className="mb-2 text-sm font-medium">Tema</p>
          <div className="flex rounded-xl bg-ink/6 p-1">
            {(['claro', 'escuro', 'sistema'] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={cn('h-9 flex-1 rounded-lg text-sm font-semibold capitalize', mode === m ? 'bg-surface shadow-sm' : 'text-muted')}>{m}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {PALETTE_FIELDS.map((f) => (
            <label key={f.key} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
              <span className="text-sm font-medium">{f.label}</span>
              <span className="flex items-center gap-2">
                <span className="font-mono text-xs text-muted">{palette[f.key].toUpperCase()}</span>
                <input type="color" value={palette[f.key]} onChange={(e) => setPalette({ ...palette, [f.key]: e.target.value })} className="size-9 cursor-pointer rounded-lg border border-line bg-transparent" aria-label={f.label} />
              </span>
            </label>
          ))}
        </div>
        <div><Button variant="secondary" onClick={() => setPalette(DEFAULT_PALETTE)}><RotateCcw className="size-4" /> Restaurar paleta Flashop</Button></div>
      </div>
    </Card>
  )
}

export function Admin() {
  const { can } = useAuth()
  const [tab, setTab] = useState<TabId>('funcionarios')
  if (!can('admin.configurar') && !can('equipe.gerir')) {
    return <Card><EmptyState title="Sem acesso ao Admin" description="Somente o proprietário e quem ele autorizar configuram o Flash Connect." /></Card>
  }
  return (
    <>
      <PageHeader title="Flash Connect Admin" subtitle="Configure a empresa sem mexer em código. Alterações críticas ficam na auditoria." />
      <div role="tablist" aria-label="Seções do Admin" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn('flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-sm font-semibold', tab === t.id ? 'bg-ink text-bg' : 'bg-surface text-ink border border-line')}>
            <t.icon className="size-4" aria-hidden />{t.label}
          </button>
        ))}
      </div>
      {tab === 'funcionarios' && <Funcionarios />}
      {tab === 'cargos' && <Cargos />}
      {tab === 'lojas' && <Lojas />}
      {tab === 'funcionalidades' && <Funcionalidades />}
      {tab === 'identidade' && <Identidade />}
    </>
  )
}
