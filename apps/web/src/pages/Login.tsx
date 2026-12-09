import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { DEFAULT_ROLES, type RoleKey } from '@/lib/permissions'
import { Alert, Button, Card, Input } from '@/components/ui'

export function Login() {
  const { demo, profile, signIn, setDemoRole } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (profile) return <Navigate to="/" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const err = await signIn(email.trim(), password)
    setBusy(false)
    if (err) setError(err)
  }

  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 grid size-16 place-items-center rounded-[18px] bg-primary shadow-lg shadow-primary/25">
            <img src="/bolt-white.png" alt="" className="h-9" />
          </div>
          <h1 className="text-[28px] font-bold tracking-tight">Flash Connect</h1>
          <p className="mt-1 text-muted">A central de gestão da Flashop</p>
        </div>

        {demo ? (
          <Card className="p-6">
            <Alert tone="warning" title="Ambiente de demonstração">
              O Supabase ainda não está configurado. Escolha um cargo para ver como o app fica para cada perfil. Nenhum dado é real.
            </Alert>
            <div className="mt-5 grid gap-2">
              {(Object.keys(DEFAULT_ROLES) as RoleKey[]).map((r) => (
                <Button key={r} variant="secondary" size="lg" onClick={() => setDemoRole(r)} className="justify-start">
                  Entrar como {DEFAULT_ROLES[r].name}
                </Button>
              ))}
            </div>
          </Card>
        ) : (
          <Card className="p-6">
            <form onSubmit={submit} className="grid gap-4">
              <Input id="email" label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              <Input id="password" label="Senha" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              {error && <Alert tone="danger" title={error} />}
              <Button type="submit" size="lg" loading={busy}>Entrar</Button>
              <p className="text-center text-xs text-muted">Acesso individual. Administradores usam verificação em duas etapas.</p>
            </form>
          </Card>
        )}
      </div>
    </div>
  )
}
