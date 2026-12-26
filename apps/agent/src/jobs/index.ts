// Registro de executores. Cada tipo de tarefa tem:
//  - run(job):    faz a operação (ex.: lança a venda no Tenfront pela tela, com Playwright)
//  - verify(job): CONFERE no sistema externo se a operação existe (usado após "sucesso" e "incerto")
//  - writes:      true se a tarefa escreve em sistema externo (erro inesperado vira "incerto")
//
// Executores habilitados: lancar_venda_tenfront e lancar_entrada_tenfront (Fase 2). O mapa das telas está
// em docs/automacao-tenfront.md.
import { tenfrontVenda } from './tenfront-venda.ts'
import { tenfrontEntrada } from './tenfront-entrada.ts'

export type JobResult = {
  outcome: 'sucesso' | 'verificado' | 'nao_encontrado' | 'falha' | 'incerto' | 'aguardando'
  summary: string
  external_ref?: string
  log?: unknown
}

export type Executor = {
  writes: boolean
  run: (job: { id: string; payload: unknown }) => Promise<JobResult>
  verify: (job: { id: string; payload: unknown; external_ref?: string | null }) => Promise<JobResult>
}

export type Gateway = (action: string, body?: Record<string, unknown>) => Promise<any>

export function executors(gateway: Gateway): Record<string, Executor> {
  return {
    lancar_venda_tenfront: tenfrontVenda(gateway),
    lancar_entrada_tenfront: tenfrontEntrada(gateway),
    // sincronizar_facilist: facilistSync,       // Fase 3
  }
}
