import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from './supabase'
import { DEFAULT_ROLES, type Permission, type RoleKey } from './permissions'

export type Profile = {
  id: string
  full_name: string
  email: string
  role_key: string
  role_name: string
  store_name: string | null
}

type AuthState = {
  loading: boolean
  /** true quando o Supabase não está configurado: dados e usuário são de demonstração. */
  demo: boolean
  session: Session | null
  profile: Profile | null
  permissions: Set<Permission>
  can: (p: Permission) => boolean
  signIn: (email: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  /** Só no modo demonstração: troca o cargo simulado. */
  setDemoRole: (r: RoleKey) => void
  /** true quando a pessoa chegou por convite ou recuperação e precisa definir a senha. */
  needsPassword: boolean
  setPassword: (password: string) => Promise<string | null>
  resetPassword: (email: string) => Promise<string | null>
}

const Ctx = createContext<AuthState | null>(null)

const DEMO_KEY = 'fc-demo-role'
const SET_PW_KEY = 'fc-set-password'

// Links de convite e de recuperação chegam com type=invite|recovery na URL.
if (typeof window !== 'undefined' && /type=(invite|recovery)/.test(window.location.hash + window.location.search)) {
  sessionStorage.setItem(SET_PW_KEY, '1')
}

function demoProfile(role: RoleKey): Profile {
  return {
    id: 'demo',
    full_name: 'Usuário de demonstração',
    email: 'demo@flashconnect.local',
    role_key: role,
    role_name: DEFAULT_ROLES[role].name,
    store_name: 'Loja demonstração',
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const demo = !isSupabaseConfigured
  const [loading, setLoading] = useState(!demo)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [permissions, setPermissions] = useState<Set<Permission>>(new Set())
  const [needsPassword, setNeedsPassword] = useState(() => sessionStorage.getItem(SET_PW_KEY) === '1')
  const [demoRole, setDemoRoleState] = useState<RoleKey | null>(() => (localStorage.getItem(DEMO_KEY) as RoleKey) || null)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!supabase || !s) { setProfile(null); setPermissions(new Set()); return }
    const [{ data: p }, { data: perms }] = await Promise.all([
      supabase.rpc('meu_perfil'),
      supabase.rpc('minhas_permissoes'),
    ])
    setProfile((Array.isArray(p) ? p[0] : p) ?? null)
    setPermissions(new Set(((perms ?? []) as { code: Permission }[]).map((r) => r.code)))
  }, [])

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadProfile(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'PASSWORD_RECOVERY') { sessionStorage.setItem(SET_PW_KEY, '1'); setNeedsPassword(true) }
      setSession(s)
      void loadProfile(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  const value = useMemo<AuthState>(() => {
    const demoPerms = demoRole ? new Set(DEFAULT_ROLES[demoRole].permissions) : new Set<Permission>()
    const perms = demo ? demoPerms : permissions
    return {
      loading,
      demo,
      session,
      profile: demo ? (demoRole ? demoProfile(demoRole) : null) : profile,
      permissions: perms,
      can: (p) => perms.has(p),
      signIn: async (email, password) => {
        if (!supabase) return 'Supabase não configurado.'
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        return error ? traduzErro(error.message) : null
      },
      signOut: async () => {
        if (demo) { localStorage.removeItem(DEMO_KEY); setDemoRoleState(null); return }
        await supabase?.auth.signOut()
      },
      setDemoRole: (r) => { localStorage.setItem(DEMO_KEY, r); setDemoRoleState(r) },
      needsPassword: !demo && needsPassword && !!session,
      setPassword: async (password) => {
        if (!supabase) return 'Supabase não configurado.'
        const { error } = await supabase.auth.updateUser({ password })
        if (error) return /should be different/i.test(error.message) ? 'Use uma senha diferente da anterior.' : 'Não foi possível salvar a senha. Tente novamente.'
        sessionStorage.removeItem(SET_PW_KEY); setNeedsPassword(false)
        return null
      },
      resetPassword: async (email) => {
        if (!supabase) return 'Supabase não configurado.'
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
        return error ? 'Não foi possível enviar o e-mail. Tente novamente em alguns minutos.' : null
      },
    }
  }, [demo, demoRole, loading, needsPassword, permissions, profile, session])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

function traduzErro(msg: string) {
  if (/invalid login/i.test(msg)) return 'E-mail ou senha incorretos.'
  if (/email not confirmed/i.test(msg)) return 'Confirme seu e-mail antes de entrar.'
  return 'Não foi possível entrar. Tente novamente.'
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth fora do AuthProvider')
  return v
}
