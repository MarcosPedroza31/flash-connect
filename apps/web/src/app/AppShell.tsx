import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Menu, Moon, Settings2, Sun, X } from 'lucide-react'
import { CATEGORY_ORDER, MODULES } from '@/modules/registry'
import { useAuth } from '@/lib/auth'
import { useFlags } from '@/lib/flags'
import { useTheme } from '@/design-system/theme'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui'

function useVisibleModules() {
  const { can } = useAuth()
  const { flags } = useFlags()
  // Distribuição desligada: só o proprietário vê, para conferir. O banco aplica a mesma regra.
  return MODULES.filter((m) => can(m.permission) && (m.id !== 'distribuicao' || flags.distribuicao || can('distribuicao.fornecedor')))
}

function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-9 place-items-center rounded-[10px] bg-primary">
        <img src="/bolt-white.png" alt="" className="h-5" />
      </div>
      {!compact && (
        <div className="leading-tight">
          <p className="text-[15px] font-bold tracking-tight text-ink">Flash Connect</p>
          <p className="text-[11px] font-medium text-muted">Flashop</p>
        </div>
      )}
    </div>
  )
}

function ThemeToggle() {
  const { mode, setMode } = useTheme()
  const dark = mode === 'escuro' || (mode === 'sistema' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  return (
    <button
      aria-label={dark ? 'Usar modo claro' : 'Usar modo escuro'}
      onClick={() => setMode(dark ? 'claro' : 'escuro')}
      title={`Tema: ${mode}`}
      className="grid size-10 place-items-center rounded-xl text-ink hover:bg-ink/5"
    >
      {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  )
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const mods = useVisibleModules()
  return (
    <aside className={cn('sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface/80 backdrop-blur-xl transition-[width] md:flex', collapsed ? 'w-[76px]' : 'w-[264px]')}>
      <div className="flex h-16 items-center justify-between px-4">
        <Logo compact={collapsed} />
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Menu principal">
        {CATEGORY_ORDER.map((cat) => {
          const items = mods.filter((m) => m.category === cat)
          if (!items.length) return null
          return (
            <div key={cat} className="mt-4">
              {!collapsed && <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">{cat}</p>}
              {items.map((m) => (
                <NavLink
                  key={m.id}
                  to={m.path}
                  end={m.path === '/'}
                  title={collapsed ? m.name : undefined}
                  className={({ isActive }) => cn(
                    'flex h-10 items-center gap-3 rounded-xl px-3 text-[14px] font-medium transition',
                    isActive ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-ink/5',
                    collapsed && 'justify-center px-0',
                  )}
                >
                  <m.icon className="size-[18px] shrink-0" aria-hidden />
                  {!collapsed && <span className="truncate">{m.name}</span>}
                </NavLink>
              ))}
            </div>
          )
        })}
        <div className="mt-4">
          <NavLink to="/admin" className={({ isActive }) => cn('flex h-10 items-center gap-3 rounded-xl px-3 text-[14px] font-medium', isActive ? 'bg-primary/10 text-primary' : 'text-ink hover:bg-ink/5', collapsed && 'justify-center px-0')}>
            <Settings2 className="size-[18px]" aria-hidden />{!collapsed && 'Flash Connect Admin'}
          </NavLink>
        </div>
      </nav>
      <button onClick={onToggle} className="m-3 flex h-10 items-center justify-center gap-2 rounded-xl text-sm text-muted hover:bg-ink/5" aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}>
        {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Recolher</>}
      </button>
    </aside>
  )
}

function BottomNav({ onMore }: { onMore: () => void }) {
  const mods = useVisibleModules().filter((m) => m.mobile).slice(0, 4)
  return (
    <nav aria-label="Navegação rápida" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
      <div className="grid grid-cols-5">
        {mods.map((m) => (
          <NavLink key={m.id} to={m.path} end={m.path === '/'} className={({ isActive }) => cn('flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', isActive ? 'text-primary' : 'text-muted')}>
            <m.icon className="size-[22px]" aria-hidden />
            {m.short ?? m.name.split(' ')[0]}
          </NavLink>
        ))}
        <button onClick={onMore} className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted">
          <Menu className="size-[22px]" aria-hidden />Mais
        </button>
      </div>
    </nav>
  )
}

function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const mods = useVisibleModules()
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Todos os módulos">
      <button className="absolute inset-0 bg-black/40" onClick={onClose} aria-label="Fechar" />
      <div className="fc-in absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-lg font-bold">Módulos</p>
          <button onClick={onClose} className="grid size-10 place-items-center rounded-xl hover:bg-ink/5" aria-label="Fechar"><X className="size-5" /></button>
        </div>
        <div className="grid grid-cols-3 gap-3">
          {mods.map((m) => (
            <NavLink key={m.id} to={m.path} onClick={onClose} className="flex flex-col items-center gap-2 rounded-2xl bg-bg p-3 text-center text-[12px] font-medium text-ink">
              <m.icon className="size-6 text-primary" aria-hidden />{m.name}
            </NavLink>
          ))}
          <NavLink to="/admin" onClick={onClose} className="flex flex-col items-center gap-2 rounded-2xl bg-bg p-3 text-center text-[12px] font-medium text-ink">
            <Settings2 className="size-6 text-primary" aria-hidden />Admin
          </NavLink>
        </div>
      </div>
    </div>
  )
}

export function AppShell() {
  const { profile, demo, signOut } = useAuth()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('fc-sidebar') === '1')
  const [more, setMore] = useState(false)
  const loc = useLocation()
  return (
    <div className="flex min-h-dvh">
      <Sidebar collapsed={collapsed} onToggle={() => { localStorage.setItem('fc-sidebar', collapsed ? '0' : '1'); setCollapsed(!collapsed) }} />
      <div className="flex min-w-0 flex-1 flex-col">
        {demo && (
          <div className="bg-warning/12 px-4 py-2 text-center text-[13px] font-medium text-warning">
            Ambiente de demonstração: nenhum sistema real está conectado e todos os números são fictícios.
          </div>
        )}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-line/60 bg-bg/80 px-4 backdrop-blur-xl md:px-8">
          <div className="md:hidden"><Logo /></div>
          <div className="hidden md:block" />
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <NavLink to="/notificacoes" aria-label="Notificações" className="grid size-10 place-items-center rounded-xl text-ink hover:bg-ink/5"><Bell className="size-5" /></NavLink>
            <div className="ml-2 hidden text-right leading-tight sm:block">
              <p className="text-sm font-semibold">{profile?.full_name}</p>
              <p className="text-xs text-muted">{profile?.role_name}{profile?.store_name ? ` · ${profile.store_name}` : ''}</p>
            </div>
            {demo && <Badge tone="warning" className="ml-1 hidden lg:inline-flex">Demo</Badge>}
            <button onClick={() => void signOut()} aria-label="Sair" className="grid size-10 place-items-center rounded-xl text-ink hover:bg-ink/5"><LogOut className="size-5" /></button>
          </div>
        </header>
        <main key={loc.pathname} className="fc-in mx-auto w-full max-w-[1280px] flex-1 px-4 pb-28 pt-6 md:px-8 md:pb-12">
          <Outlet />
        </main>
      </div>
      <BottomNav onMore={() => setMore(true)} />
      <MoreSheet open={more} onClose={() => setMore(false)} />
    </div>
  )
}
