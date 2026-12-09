# Decisões técnicas (Fase 1)

| # | Decisão | Motivo |
|---|---------|--------|
| 1 | Monorepo com `apps/web`, `apps/agent`, `supabase/` | Cada parte evolui e é implantada sozinha, com tipos e regras compartilháveis. |
| 2 | PWA (não app nativo) | Instalável em iOS, Android, Windows e macOS sem loja; atualizações imediatas. |
| 3 | Supabase próprio do Flash Connect | Isola o Flash Connect do financeiro (Pedroza Gestão), que é lido por uma camada somente leitura. |
| 4 | Permissões por código (`vendas.registrar`…) em cargos + exceções por pessoa | Granularidade sem multiplicar cargos; a função `tem_permissao()` é a única regra usada pelo RLS e pelas Edge Functions. |
| 5 | Interface só esconde; quem bloqueia é o banco | Segurança não depende do frontend. Testado: vendedor não lê a fila, não aprova tarefas e não altera flags. |
| 6 | Fila com `idempotency_key` única e estados explícitos | Impede venda duplicada. Erro no meio de uma escrita vira `resultado_incerto`; a tarefa só volta a rodar como **verificação**, nunca como nova escrita. |
| 7 | Mac Mini fala só com a Edge Function `agent-gateway` | Conexão iniciada pelo agente, token próprio (hash no banco, segredo no Keychain), três ações possíveis (heartbeat, claim, report). |
| 8 | Agente só executa tipos registrados no código | A IA ou uma página externa não conseguem mandar o Mac Mini executar comandos arbitrários. |
| 9 | `audit_logs` somente inserção (trigger) e sem política de escrita para usuários | Registros não podem ser alterados nem apagados. |
| 10 | Modo demonstração explícito | Sem Supabase, dados fictícios com selo; com Supabase, telas sem integração mostram estado vazio em vez de números inventados. |
| 11 | Feature flags por módulo | Os 22 módulos existem como rota; os de fases futuras mostram "em breve" e do que dependem. |
