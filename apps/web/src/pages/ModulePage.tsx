import { Clock3, Lock } from 'lucide-react'
import type { ModuleDef } from '@/modules/registry'
import { useFlags } from '@/lib/flags'
import { useAuth } from '@/lib/auth'
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui'

const DEPENDS: Record<string, string> = {
  vendas: 'Leitura do Tenfront e o Flash Connect Agent no Mac Mini.',
  estoque: 'API de consulta do Tenfront.',
  conferencia: 'Relação de estoque do Tenfront.',
  scanner: 'Catálogo de produtos sincronizado do Tenfront.',
  reconhecimento: 'Catálogo real e o serviço de IA configurado.',
  crm: 'API ou chave de integração do Deep CRM.',
  financeiro: 'Acesso somente leitura ao Pedroza Gestão.',
  metas: 'Vendas reais do Tenfront e as regras do Simulador Móbile.',
  comissoes: 'Vendas reais e as regras do Simulador Móbile.',
  ranking: 'Vendas e atendimentos reais.',
  'flash-ai': 'Os conectores reais, para responder só com dados verdadeiros.',
  relatorios: 'Os conectores de vendas e financeiro.',
  cobrancas: 'Recebíveis do Pedroza Gestão.',
  distribuicao: 'Conector do Facilist (API, exportação ou automação autorizada).',
  prevendas: 'Catálogo da distribuição (Facilist).',
  compras: 'Pré-vendas e catálogo da distribuição.',
}

/** Tela padrão de um módulo cuja funcionalidade ainda não foi liberada. */
export function ModulePage({ mod }: { mod: ModuleDef }) {
  const { flags } = useFlags()
  const { can } = useAuth()
  if (!can(mod.permission)) {
    return <Card><EmptyState icon={Lock} title="Sem acesso a este módulo" description="Peça ao administrador para liberar a permissão no seu cargo." /></Card>
  }
  return (
    <>
      <PageHeader title={mod.name} subtitle={mod.summary} actions={<Badge tone="neutral">Módulo {mod.n} de 22 · Fase {mod.phase}</Badge>} />
      <Card>
        <EmptyState
          icon={Clock3}
          title={flags[mod.flag] ? 'Estrutura pronta, aguardando integração' : 'Em breve'}
          description={`Este módulo ganha funcionalidade na Fase ${mod.phase}. Depende de: ${DEPENDS[mod.id] ?? 'configuração no Admin.'}`}
        />
      </Card>
    </>
  )
}
