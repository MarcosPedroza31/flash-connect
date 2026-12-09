// Registro de executores. Cada tipo de tarefa tem:
//  - run(job):    faz a operação (ex.: lança a venda no Tenfront pela tela, com Playwright)
//  - verify(job): CONFERE no sistema externo se a operação existe (usado após "sucesso" e "incerto")
//  - writes:      true se a tarefa escreve em sistema externo (erro inesperado vira "incerto")
//
// Fase 1: nenhum executor está habilitado. O executor do Tenfront entra na Fase 2,
// depois de mapear as telas do Tenfront com um usuário de automação autorizado.

export type JobResult = {
  outcome: 'sucesso' | 'verificado' | 'nao_encontrado' | 'falha' | 'incerto'
  summary: string
  external_ref?: string
  log?: unknown
}

export type Executor = {
  writes: boolean
  run: (job: { id: string; payload: unknown }) => Promise<JobResult>
  verify: (job: { id: string; payload: unknown; external_ref?: string | null }) => Promise<JobResult>
}

export const EXECUTORS: Record<string, Executor> = {
  // lancar_venda_tenfront: tenfrontSale,      // Fase 2
  // sincronizar_facilist: facilistSync,       // Fase 3
}
