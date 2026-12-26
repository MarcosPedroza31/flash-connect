# Preços da distribuição (Facilist)

A leitura é feita no Chrome do dono, onde o Facilist já está logado. Não há outro login nem senha guardada. Só consulta: não pede, não busca e não chama fornecedor.

## Quem vê o quê
| | Preço | Fornecedor, local e observação |
|---|---|---|
| Toda a equipe (`distribuicao.ver`) | sim | não |
| Proprietário (`distribuicao.fornecedor`) | sim | sim |

A trava é do banco. As tabelas de fornecedores e de ofertas só abrem com `distribuicao.fornecedor`; a equipe lê pela função `distribuicao_precos`, que não devolve o fornecedor. O nome também não entra na central de automação.

## Como uma leitura entra no app
1. No Chrome do dono, o Claude abre uma aba em `https://facilist.com.br/app/catalogo`, cola `apps/agent/src/facilist/coletor.js` e chama `fcFacilist.ler()`. Em cerca de 25 segundos o Chrome baixa `facilist-<data>.json`. Se uma categoria não carregar inteira, nada é baixado e `fcFacilist.estado.erro` diz o motivo.
2. Em `apps/agent`, conferir sem enviar: `npm run importar-facilist -- <arquivo>`.
3. Enviar: o mesmo comando com `--enviar` e a variável `FC_GATEWAY_URL`. O banco grava tudo ou nada, e o arquivo é apagado do Mac.

## Para ligar (nada disto acontece sozinho)
1. Aplicar a migração `0012_distribuicao_facilist.sql` e implantar a função `agent-gateway`. O hash do token do Mac Mini precisa estar em `automation_agents`.
2. Fazer uma leitura e comparar alguns preços com a tela do Facilist.
3. Ligar o módulo "Estoque da distribuição" no Admin.
4. Só depois, agendar a leitura diária das 12h30 (horário da Bahia).

## Limites conhecidos
- A leitura precisa do Mac Mini ligado, do Chrome aberto com o Facilist logado e do Claude aberto.
- O Facilist não publica API. Se o site mudar, a leitura falha e os preços antigos continuam na tela, com a data da última leitura.
- Leitura com mais de 6 horas é recusada. Cotações mais de 48 horas mais velhas que a mais nova da leitura não entram no preço atual; se a mais nova não é de hoje, a tela avisa a data.
