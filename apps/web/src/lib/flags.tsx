import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { DEFAULT_FLAGS } from '@/modules/registry'
import { supabase } from './supabase'
import { useAuth } from './auth'

type FlagsState = { flags: Record<string, boolean>; setFlag: (key: string, on: boolean) => Promise<string | null>; loading: boolean }
const Ctx = createContext<FlagsState | null>(null)

export function FlagsProvider({ children }: { children: ReactNode }) {
  const { demo, session } = useAuth()
  const [flags, setFlags] = useState<Record<string, boolean>>(() => {
    if (!demo) return DEFAULT_FLAGS
    try { return { ...DEFAULT_FLAGS, ...JSON.parse(localStorage.getItem('fc-flags') || '{}') } } catch { return DEFAULT_FLAGS }
  })
  const [loading, setLoading] = useState(!demo)

  useEffect(() => {
    if (demo || !supabase || !session) { setLoading(false); return }
    supabase.from('feature_flags').select('key, enabled').then(({ data }) => {
      if (data) setFlags({ ...DEFAULT_FLAGS, ...Object.fromEntries(data.map((r) => [r.key, r.enabled])) })
      setLoading(false)
    })
  }, [demo, session])

  const setFlag = async (key: string, on: boolean) => {
    if (demo || !supabase) {
      const next = { ...flags, [key]: on }
      localStorage.setItem('fc-flags', JSON.stringify(next))
      setFlags(next)
      return null
    }
    const { error } = await supabase.from('feature_flags').upsert({ key, enabled: on })
    if (error) return 'Sem permissão para alterar esta configuração.'
    setFlags((f) => ({ ...f, [key]: on }))
    return null
  }

  return <Ctx.Provider value={{ flags, setFlag, loading }}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFlags() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useFlags fora do FlagsProvider')
  return v
}
