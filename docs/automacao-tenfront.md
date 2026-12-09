# Automação do Tenfront: mapa das telas

Levantado no Chrome do dono em 09/12/2026, sem gravar nada. Serve de base para o executor `lancar_venda_tenfront` do agente.

## Acesso
- App web: https://app.tenfront.com (login do usuário; sessão fica no navegador do agente).
- A loja ativa aparece no menu do usuário (canto superior direito, ex.: "FLASHOP JEQUIÉ-BA"). O agente precisa conferir a loja antes de lançar.
- Leitura de dados: o Tenfront tem um conector MCP somente leitura (lojas: DEPÓSITO (CD), FLASHOP JEQUIÉ-BA, FLASHOP ALVES PEREIRA, FLASHOP IPIAÚ-BA). Não há tela de API/token nas Configurações da loja; a forma de o servidor do Flash Connect ler o Tenfront ainda precisa ser confirmada com o Tenfront.

## Lançar venda: "Venda expressa" (recomendada para o robô)
URL: `https://app.tenfront.com/atendimento?expressa=true` (abre um modal único; atalhos F2 buscar produto, F9 confirmar, Esc fechar).

Campos:
| Campo | Tipo | Observação |
|---|---|---|
| Atendente | combobox | nome do usuário no Tenfront |
| Vendedor | combobox | opções = vendedores cadastrados no Tenfront → usar `employees.tenfront_seller_ref` |
| Data da venda | texto dd/mm/aaaa | padrão hoje |
| Tipo de venda | combobox | Varejo, Atacado |
| Identificação | texto | opcional (nome do cliente) |
| Termos de garantia | busca | opcional |
| Observação na nota | texto | opcional, sai impressa |
| Tipo de produto | combobox | Dispositivo, Acessório com identificação, Acessório sem identificação, Peça com identificação, Peça sem identificação |
| Produto | texto | "Bipe a etiqueta ou digite o IMEI / nº de série" |
| Desconto | R$ ou % (switch) | respeitar `employees.discount_limit` e aprovação |
| Pagamento | botões | Dinheiro, Pix, Débito, Crédito, TED; data de recebimento opcional; Valor; "Adicionar pagamento" (aceita mais de um) |
| Confirmar venda | botão | ação irreversível |

## Atendimento completo (alternativa)
URL: `https://app.tenfront.com/atendimento?novo=true`. Assistente em 4 passos: 1 Dados gerais (cliente com CPF/CNPJ obrigatório, atendente, vendedor, data, tipo, origem, intenção), 2 Venda, 3 Brinde, 4 Pagamento. Usar quando a venda tiver cliente identificado.

## Verificação (nunca repetir a escrita sem conferir)
Depois de confirmar, a venda aparece na lista de atendimentos com sequência `ATE-…`. O agente confere por leitura (lista de atendimentos do dia filtrando vendedor, valor e IMEI) e só então reporta `verificado` com a sequência em `external_ref`. Se a tela travar depois do clique em confirmar, reporta `incerto`.
