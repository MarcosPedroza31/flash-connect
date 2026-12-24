import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from '@/lib/auth'
import { FlagsProvider } from '@/lib/flags'
import { ThemeProvider } from '@/design-system/theme'
import { MODULES } from '@/modules/registry'
import { AppShell } from './AppShell'
import { Login } from '@/pages/Login'
import { Dashboard, DashboardSkeleton } from '@/pages/Dashboard'
import { Admin } from '@/pages/Admin'
import { Integracoes } from '@/pages/Integracoes'
import { Automacao } from '@/pages/Automacao'
import { Auditoria, Notificacoes } from '@/pages/Simple'
import { ModulePage } from '@/pages/ModulePage'
import { Estoque } from '@/pages/Estoque'
import { Metas } from '@/pages/Metas'
import { Comissoes } from '@/pages/Comissoes'
import { Simulador } from '@/pages/Simulador'
import { Trocas } from '@/pages/Trocas'
import { Vendas } from '@/pages/Vendas'
import { Entrada } from '@/pages/Entrada'
import { Distribuicao } from '@/pages/Distribuicao'

const BUILT: Record<string, () => React.ReactElement> = {
  dashboard: () => <Dashboard />,
  estoque: () => <Estoque />,
  scanner: () => <Estoque scanner />,
  metas: () => <Metas />,
  comissoes: () => <Comissoes />,
  simulador: () => <Simulador />,
  trocas: () => <Trocas />,
  vendas: () => <Vendas />,
  entrada: () => <Entrada />,
  distribuicao: () => <Distribuicao />,
  integracoes: () => <Integracoes />,
  automacao: () => <Automacao />,
  notificacoes: () => <Notificacoes />,
  auditoria: () => <Auditoria />,
  funcionarios: () => <Admin />,
}

function Protected() {
  const { loading, profile, needsPassword } = useAuth()
  if (loading) return <div className="mx-auto max-w-[1280px] p-6"><DashboardSkeleton /></div>
  if (!profile || needsPassword) return <Navigate to="/entrar" replace />
  return <AppShell />
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <FlagsProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/entrar" element={<Login />} />
              <Route element={<Protected />}>
                {MODULES.map((m) => (
                  <Route key={m.id} path={m.path} element={BUILT[m.id] ? BUILT[m.id]() : <ModulePage mod={m} />} />
                ))}
                <Route path="/admin" element={<Admin />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </FlagsProvider>
      </AuthProvider>
    </ThemeProvider>
  )
}
