import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { DEFAULT_ROLES, type RoleKey } from '@/lib/permissions'
import { Alert, Button, Card, Input } from '@/components/ui'

export function Login() {
  const { demo, loading, session, profile, needsPassword, signIn, signOut, setDemoRole, setPassword: savePassword, resetPassword } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (profile && !needsPassword) return <Navigate to="/" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null); setInfo(null)
    const err = await signIn(email.trim(), password)
    setBusy(false)
    if (err) setError(err)
  }

  const submitNewPassword = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (password.length < 8) return setError('A senha precisa ter pelo menos 8 caracteres.')
    if (password !== confirm) return setError('As senhas não conferem.')
    setBusy(true)
    const err = await savePassword(password)
    setBusy(false)
    if (err) setError(err)
  }

  const forgot = async () => {
    setError(null); setInfo(null)
    if (!email.trim()) return setError('Digite seu e-mail acima para receber o link.')
    setBusy(true)
    const err = await resetPassword(email.trim())
    setBusy(false)
    if (err) setError(err)
    else setInfo('Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha.')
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
        ) : needsPassword ? (
          <Card className="p-6">
            <form onSubmit={submitNewPassword} className="grid gap-4">
              <div>
                <h2 className="text-[17px] font-semibold">Crie sua senha</h2>
                <p className="mt-1 text-sm text-muted">{session?.user.email}</p>
              </div>
              <Input id="new-password" label="Nova senha" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              <Input id="confirm-password" label="Repita a senha" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              {error && <Alert tone="danger" title={error} />}
              <Button type="submit" size="lg" loading={busy}>Salvar senha e entrar</Button>
            </form>
          </Card>
        ) : session && !profile && !loading ? (
          <Card className="p-6">
            <Alert tone="warning" title="Conta ainda não vinculada">
              Seu login existe, mas ainda não foi ligado a um cadastro de funcionário. Peça ao administrador para vincular sua conta.
            </Alert>
            <Button variant="secondary" size="lg" className="mt-4 w-full" onClick={() => void signOut()}>Sair</Button>
          </Card>
        ) : (
          <Card className="p-6">
            <form onSubmit={submit} className="grid gap-4">
              <Input id="email" label="E-mail" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
              <Input id="password" label="Senha" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              {error && <Alert tone="danger" title={error} />}
              {info && <Alert tone="info" title={info} />}
              <Button type="submit" size="lg" loading={busy}>Entrar</Button>
              <button type="button" onClick={() => void forgot()} className="text-center text-sm text-primary">Esqueci minha senha</button>
            </form>
          </Card>
        )}
      </div>
    </div>
  )
}
