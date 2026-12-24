# Preços da distribuição (Facilist)

O robô do Mac Mini abre o catálogo do Facilist, uma categoria por vez, e guarda os preços que a tela recebe. Só lê: não pede, não busca e não chama fornecedor.

## Quem vê o quê
| | Preço | Fornecedor, local e observação |
|---|---|---|
| Toda a equipe (`distribuicao.ver`) | sim | não |
| Proprietário (`distribuicao.fornecedor`) | sim | sim |

A trava é do banco. As tabelas de fornecedores e de ofertas só abrem com `distribuicao.fornecedor`; a equipe lê pela função `distribuicao_precos`, que não devolve o fornecedor. O nome também não entra na fila de tarefas.

## Para ligar (nada disto acontece sozinho)
1. Aplicar a migração `0012_distribuicao_facilist.sql` e implantar a função `agent-gateway`.
2. No Mac Mini, em `apps/agent`: `npm run entrar-facilist`, entrar na conta e fechar a janela. O perfil do Chrome é separado do Tenfront.
3. Liberar a tarefa para o agente:
   `update automation_agents set capabilities = array_append(capabilities, 'sincronizar_facilist') where name = 'Mac Mini' and not 'sincronizar_facilist' = any(capabilities);`
4. Ligar o módulo "Estoque da distribuição" no Admin e usar o botão "Pedir leitura" para o primeiro teste. Conferir alguns preços com a tela do Facilist.
5. Só depois, a leitura diária às 12h30 da Bahia (15h30 UTC):
   ```sql
   select cron.schedule('facilist-diario', '30 15 * * *', $$
     insert into public.automation_jobs (job_type, status, priority, idempotency_key)
     values ('sincronizar_facilist', 'na_fila', 9, 'facilist:diario:' || current_date) on conflict (idempotency_key) do nothing $$);
   ```

## Limites conhecidos
- O Facilist não publica API. Se o site mudar as respostas do catálogo, a leitura falha e os preços antigos continuam na tela, com a data da última leitura.
- Enquanto lê (até 4 minutos), o robô não lança vendas.
- Cotações com mais de 48 horas não entram no preço atual.
