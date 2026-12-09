import { useEffect, useState } from 'react'
import { CircleDashed, PlugZap, RefreshCw } from 'lucide-react'
import { useAuth } from '@/lib/auth'
import { supabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/format'
import { Alert, Badge, Button, Card, PageHeader } from '@/components/ui'

type Conn = {
  key: string
  name: string
  role: string
  method: string
  needs: string
  status: 'nao_configurado' | 'configurado' | 'ok' | 'erro'
  last_check_at?: string | null
  last_error?: string | null
}

/** Catálogo de conectores. Nenhum endpoint é presumido: cada um só é ligado com a documentação do sistema. */
const CATALOG: Conn[] = [
  { key: 'tenfront', name: 'Tenfront', role: 'Produtos, estoque, preços, vendas, IMEIs', method: 'API de consulta + automação no Mac Mini para lançar vendas', needs: 'Documentação da API e token de leitura; usuário de automação', status: 'nao_configurado' },
  { key: 'deep_crm', name: 'Deep CRM', role: 'Atendimentos, leads, conversões', method: 'API do Deep CRM', needs: 'Documentação e chave de integração', status: 'nao_configurado' },
  { key: 'pedroza_gestao', name: 'Pedroza Gestão', role: 'Receitas, despesas, contas, fluxo de caixa', method: 'Acesso somente leitura ao Supabase pedroza-gestao', needs: 'Aprovação do administrador para a visão de leitura', status: 'nao_configurado' },
  { key: 'facilist', name: 'Facilist', role: 'Preços e disponibilidade de distribuidores', method: 'API/exportação oficial ou automação autorizada no Mac Mini', needs: 'Confirmar se há API; login autorizado', status: 'nao_configurado' },
  { key: 'simulador_mobile', name: 'Simulador Móbile', role: 'Regras de metas e comissões', method: 'Importação ou reprodução autorizada das regras', needs: 'As regras atuais (planilha ou documento)', status: 'nao_configurado' },
  { key: 'mac_mini', name: 'Flash Connect Agent', role: 'Executor de automações no Mac Mini', method: 'Agente local com conexão de saída autenticada', needs: 'Instalar o agente e registrar o token do agente', status: 'nao_configurado' },
]

const STATUS = {
  nao_configurado: { label: 'Não configurado', tone: 'neutral' as const },
  configurado: { label: 'Configurado, não testado', tone: 'info' as const },
  ok: { label: 'Conectado', tone: 'success' as const },
  erro: { label: 'Com erro', tone: 'danger' as const },
}

export function Integracoes() {
  const { demo } = useAuth()
  const [rows, setRows] = useState<Conn[]>(CATALOG)
  const [testing, setTesting] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'info' | 'danger' | 'success'; text: string } | null>(null)

  useEffect(() => {
    if (demo || !supabase) return
    supabase.from('integrations').select('key, status, last_check_at, last_error').then(({ data }) => {
      if (!data) return
      setRows(CATALOG.map((c) => ({ ...c, ...(data.find((d) => d.key === c.key) ?? {}) })))
    })
  }, [demo])

  const test = async (c: Conn) => {
    setTesting(c.key); setMsg(null)
    if (demo || !supabase) {
      setTesting(null)
      setMsg({ tone: 'info', text: `${c.name}: não há credencial cadastrada, então não há o que testar. No modo demonstração nenhuma conexão é simulada.` })
      return
    }
    const { data, error } = await supabase.functions.invoke('integration-test', { body: { key: c.key } })
    setTesting(null)
    if (error) setMsg({ tone: 'danger', text: `${c.name}: o teste não pôde ser executado.` })
    else setMsg({ tone: data?.ok ? 'success' : 'danger', text: `${c.name}: ${data?.message ?? 'sem resposta'}` })
  }

  return (
    <>
      <PageHeader title="Central de integrações" subtitle="Status real de cada conector. Nada aparece como conectado sem estar." />
      {msg && <div className="mb-4"><Alert tone={msg.tone} title={msg.text} /></div>}
      <div className="grid gap-3 md:grid-cols-2">
        {rows.map((c) => (
          <Card key={c.key} className="flex flex-col p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="grid size-11 place-items-center rounded-xl bg-primary/10"><PlugZap className="size-5 text-primary" aria-hidden /></div>
                <div><p className="font-semibold">{c.name}</p><p className="text-sm text-muted">{c.role}</p></div>
              </div>
              <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
            </div>
            <dl className="mt-4 grid gap-2 text-sm">
              <div><dt className="text-muted">Como conecta</dt><dd>{c.method}</dd></div>
              <div><dt className="text-muted">O que falta</dt><dd>{c.needs}</dd></div>
              {c.last_check_at && <div><dt className="text-muted">Último teste</dt><dd>{formatDateTime(c.last_check_at)}</dd></div>}
              {c.last_error && <div><dt className="text-muted">Último erro</dt><dd className="text-danger">{c.last_error}</dd></div>}
            </dl>
            <div className="mt-auto flex gap-2 pt-4">
              <Button variant="secondary" size="sm" loading={testing === c.key} onClick={() => void test(c)}>
                {c.status === 'nao_configurado' ? <CircleDashed className="size-4" /> : <RefreshCw className="size-4" />} Testar conexão
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-xs text-muted">Credenciais ficam como segredos das Edge Functions ou no Keychain do Mac Mini. Nunca no navegador.</p>
    </>
  )
}
