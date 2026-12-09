import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type Palette = {
  primary: string
  bgLight: string
  surfaceLight: string
  textLight: string
  muted: string
  bgDark: string
  surfaceDark: string
}

export const DEFAULT_PALETTE: Palette = {
  primary: '#FF6900',
  bgLight: '#F5F5F7',
  surfaceLight: '#FFFFFF',
  textLight: '#1D1D1F',
  muted: '#86868B',
  bgDark: '#111113',
  surfaceDark: '#242426',
}

type Mode = 'claro' | 'escuro' | 'sistema'

type ThemeState = {
  mode: Mode
  setMode: (m: Mode) => void
  palette: Palette
  setPalette: (p: Palette) => void
}

const Ctx = createContext<ThemeState | null>(null)

function applyPalette(p: Palette, dark: boolean) {
  const r = document.documentElement.style
  r.setProperty('--fc-primary', p.primary)
  r.setProperty('--fc-bg', dark ? p.bgDark : p.bgLight)
  r.setProperty('--fc-surface', dark ? p.surfaceDark : p.surfaceLight)
  r.setProperty('--fc-text', dark ? '#F5F5F7' : p.textLight)
  r.setProperty('--fc-muted', p.muted)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? p.bgDark : p.bgLight)
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem('fc-mode') as Mode) || 'sistema')
  const [palette, setPaletteState] = useState<Palette>(() => {
    try { return { ...DEFAULT_PALETTE, ...JSON.parse(localStorage.getItem('fc-palette') || '{}') } } catch { return DEFAULT_PALETTE }
  })

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => {
      const dark = mode === 'escuro' || (mode === 'sistema' && mq.matches)
      document.documentElement.classList.toggle('dark', dark)
      applyPalette(palette, dark)
    }
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [mode, palette])

  return (
    <Ctx.Provider
      value={{
        mode,
        setMode: (m) => { localStorage.setItem('fc-mode', m); setModeState(m) },
        palette,
        setPalette: (p) => { localStorage.setItem('fc-palette', JSON.stringify(p)); setPaletteState(p) },
      }}
    >
      {children}
    </Ctx.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useTheme fora do ThemeProvider')
  return v
}
