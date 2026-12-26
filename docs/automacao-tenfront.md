# Automação do Tenfront: mapa das telas

Levantado no Chrome do dono em 09/12/2026, sem gravar nada. Serve de base para o executor `lancar_venda_tenfront` do agente.

## Acesso
- App web: https://app.tenfront.com (login do usuário; sessão fica no navegador do agente).
- A loja ativa aparece no menu do usuário (canto superior direito, ex.: "FLASHOP JEQUIÉ-BA"). O agente precisa conferir a loja antes de lançar.
- **Troca de loja** (conferida em 23/12/2026): botão com `aria-label="Menu do usuário"` → `empresa-switcher` ("Trocar de empresa") → `empresa-switcher-item-<id da empresa>`. A lista omite a loja ativa. A loja que vale para gravar é o `empresa_id` do token da sessão; a da tela fica em `tenfront:useEmpresaStore:v1` no localStorage. O robô troca e confere as duas (`apps/agent/src/jobs/tenfront-loja.ts`).
- **Usuário próprio para o robô:** a loja ativa fica salva na conta do Tenfront, não no navegador. Se o robô usar o login de uma pessoa, a troca dele pode mudar a loja dela também. Use um usuário só do robô, com acesso às três lojas.
- **API oficial de leitura: TenFront API v2** — https://api.tenfront.com/v2/docs (OpenAPI em /v2/openapi.yaml). Só GET, `Authorization: Bearer <token>`, uma chave por empresa (Configurações › Integrações › Chave API; limite de 5 chaves; segredo exibido uma vez). 52 rotas, entre elas: /v2/atendimentos(/{id}), /v2/estoque-identificado, /v2/estoque-nao-identificado, /v2/estoque-items, /v2/estoque-movimentos, /v2/produtos (preços de venda), /v2/clientes, /v2/usuarios (equipe), /v2/lojas, /v2/metas, /v2/resultado-por-produto, /v2/contas-a-receber, /v2/contas-a-pagar, /v2/caixas, /v2/ordens-servico, /v2/taxas-cartao, /v2/tabela-troca, /v2/chave (uso do limite por minuto).
- Também há o conector MCP somente leitura (lojas: DEPÓSITO (CD), FLASHOP JEQUIÉ-BA, FLASHOP ALVES PEREIRA, FLASHOP IPIAÚ-BA). Não há tela de API/token nas Configurações da loja; a forma de o servidor do Flash Connect ler o Tenfront ainda precisa ser confirmada com o Tenfront.

## Venda expressa (NÃO usar: não vincula cliente)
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

## Atendimento completo (caminho do robô: o dono exige cliente vinculado)
URL: `https://app.tenfront.com/atendimento?novo=true`. Assistente em 4 passos. Avançar etapas NÃO cria registro no Tenfront (conferido pela leitura em 09/12/2026); só a confirmação final grava.

1. **Dados gerais**
   - Tipo de pesquisa: "Por CPF / CNPJ" ou "Por nome" → campo obrigatório → lista de resultados (nome + documento) → clicar no cliente. "Próximo" fica desabilitado até selecionar ("Busque e selecione um cliente antes de continuar.").
   - Atendimento: Atendente, Vendedor (combobox), Data da venda, Tipo de venda (Varejo/Atacado), "Como conheceu a loja?", "Qual a intenção do cliente?" (padrão "Somente comprar um produto").
2. **Venda**
   - Consultar por código: Sim/Não. Identificação: IMEI, Número de série, Código interno.
   - IMEI* (15 ou 16 dígitos) → Produto é preenchido sozinho; Estoque fiscal, Cor, Valor de varejo, Desconto (R$ ou %), Acréscimo; botões "Fazer checklist" e "Adicionar". Lista "Produtos adicionados" à direita.
   - Acessório sem IMEI: "Consultar por código" = Não → campo "Produto (nome ou SKU)" com busca → escolher → Adicionar (ex.: BLINDAGEM - BRILHANTE FRONTAL, R$ 127,00).
3. **Brinde** (opcional): Produto brinde (nome ou SKU), Marca, Grupo, Valor, Desconto, Quantidade, Adicionar. Pode seguir com "Próximo" sem brinde.
4. **Pagamento**
   - Adicionar pagamento: Forma (Dinheiro, Cartão, Pix, TED) + Valor + Adicionar. Cartão abre: Máquina, Bandeira, Parcelas, Data de recebimento, Valor com taxa, Autorização (NSU).
   - Desconto (R$ ou %), Termos de garantia (busca), Observações para o cliente (sai na nota) e Observações internas.
   - Resumo: Compra, Troca, Frete, totais por forma, Descontos, Saldo. Aviso "Saldo não fechou — diferença R$ X" até fechar.
   - Botão final **"Gerar nota"** = grava a venda e emite a nota. Ação irreversível: só o robô, uma vez, com idempotência.

Cancelar: o botão Cancelar do assistente não respondeu no teste; o rascunho fica na tela ao voltar para `?novo=true`.

## Verificação (nunca repetir a escrita sem conferir)
Depois de confirmar, a venda aparece na lista de atendimentos com sequência `ATE-…`. O agente confere por leitura (lista de atendimentos do dia filtrando vendedor, valor e IMEI) e só então reporta `verificado` com a sequência em `external_ref`. Se a tela travar depois do clique em confirmar, reporta `incerto`.

## Seletores estáveis (data-testid), conferidos em 14/12/2026
O Tenfront marca os campos com `data-testid`; o robô (`apps/agent/src/jobs/tenfront-venda.ts`) usa só estes.

- **Dados gerais**: `dg-tipo-pesquisa` (Por CPF / CNPJ, Por nome), `dg-cliente-busca` + `dg-buscar-documento`; resultados em `.tf-glass-popover li button` (nome + documento). Depois de escolher, `dg-nome` vem preenchido e aparece "Atualizar cliente" (o robô NÃO clica: grava o cadastro). `dg-vendedor-select`, `dg-atendente-select`, `dg-data-venda`, `dg-tipo-venda`, `dg-como-conheceu`, `dg-intencao-select` (Upgrade / Downgrade / Somente comprar um produto / Somente vender um aparelho), `dg-proximo`.
- **Troca** (aparece quando a intenção é Upgrade/Downgrade; vira a etapa 2 de 5): `tc-possui-imei`, `tc-categoria` (LACRADO, Novo, Seminovo), `tc-produto-busca`, `tc-cor`, `tc-estoque` (Loja, Manutenção, Reserva…; trocas recentes entram em "Loja"), `tc-imei`, `tc-serie`, `tc-avarias-trigger` + `tc-avaria-option` (Bateria, Botão power, Câmera frontal, Câmeras traseira, Face ID, Flex auricular, Flex botões, Lente de câmera, Marcas de uso (Fraco), NFC, Tela, Vidro traseiro), `tc-minimo-sugerido`, `tc-maximo-sugerido`, `tc-proposta`, `tc-checklist`, `tc-adicionar`, `tc-proximo`. A avaria marcada aqui chega na API (linha de troca), conferido no atendimento 9036.
- **Venda**: `vd-consultar-codigo` (Sim/Não), `vd-identificacao` (IMEI / Número de série / Código interno), `vd-imei-busca`, `vd-produto-busca` (quando "Não"; resultados em `.tf-glass-popover li button` com nome, preço e SKU), `vd-valor-varejo`, `vd-desconto-valor`, `vd-desconto-modo`, `vd-acrescimo`, `vd-adicionar`, `vd-proximo`.
- **Brinde**: `bd-proximo`.
- **Pagamento**: `pg-forma-pagamento` (Dinheiro, Cartão, Pix, TED), `tender-valor`, cartão: `tender-maquina-select` (BOLETO PAYJOY, INFINITY VM CNPJ, PAGBANK, REDE CRÉDITO, REDE DEBITO, REDE PARA APARELHO, STONE VM, SUMUP), `tender-bandeira-select` (Mastercard, Visa, Elo, American Express, Outras), `tender-parcelas` (Débito, 01…24), `tender-valor-com-taxa`, `tender-autorizacao-id`; `pg-adicionar-pagamento`, `pg-desconto-*`, `pg-termo`, `saldo-chip`, **`finalizar` = "Gerar nota"**.
- Sair da tela com rascunho abre o aviso "Sair do site?" (o robô aceita e descarta; nada foi gravado).

## Nota de entrada (cadastro de produtos), levantado em 17/12/2026, só leitura
Menu Fiscal › Nota de entrada (`/configuracoes/fiscal/nota-entrada`). Botão "Nota de entrada" abre: Regularizar entrada, **Entrada manual** (`?novo=true&tab=manual`), **Importar XML** (`?novo=true&tab=xml`), Entrada fiscal de troca, Devolução de Garantia. Nada foi enviado nem salvo no levantamento.

- **Importar XML**: `impxml-upload-input` (aceita .xml). O upload cria um rascunho (`impxml-sem-draft` só aparece sem rascunho). Depois: vincular cada linha do XML a um produto do cadastro (`impxml-vincular-linha-{i}`, com contador e aviso "fora"), produtos (`impxml-prod-linha-{i}`, `impxml-prod-adicionado-row`, selo automático), pagamento (`impxml-ja-entrou-*`: compra, custo, financeiro, pagamento) e resumo (`impxml-resumo-xml`). Os IMEIs não vêm no XML: o Tenfront pede a identificação de cada unidade.
- **Entrada manual** (4 passos, `entman-stepper`):
  1. Dados gerais: `entman-data-emissao`, `entman-tipo-fornecedor` (Pessoa física/jurídica), `entman-fornecedor-documento` + `-buscar`, `-nome`, `-ie`/`-ie-isento`, endereço (`-cep`, `-numero`, `-endereco`, `-bairro`, `-estado`, `-cidade`), `entman-dg-proximo`.
  2. Produtos: `entman-prod-busca`/`-sugestoes`/`-option` (ou `-cadastrar`), `-tipo-produto`, `-categoria`, `-subcategoria`, `-cor`, `-estoque`, `-possui-identificacao`, `-identificacao-tipo`, **`entman-prod-identificacao`** (IMEI 1) e **`entman-prod-imei2`**, com validações `-identificacao-invalido`, `-identificacao-ja-no-estoque`, `-imei2-invalido`; `-quantidade`, `-custo`, `-valor-venda`, `-adicionar`; lista `entman-prod-adicionado-row`; `entman-prod-proximo`.
  3. Pagamento: `entman-pag-forma`, `-conta`, `-ja-foi-pago`, `-data-pagamento`, `-parcelado`/`-parcelas`, `-desconto`, `-adicionar`, `-proximo`.
  4. Resumo: `entman-resumo-adicionar-identificacao`, `-regra-fiscal`, observações, `-o-que-sera-gerado`, **`entman-resumo-confirmar`** (grava; ação irreversível, só o robô, uma vez).
- **Importar XML na prática** (nota real da Gazin, 50 Galaxy A08, 17/12/2026; rascunho cancelado, nada gravado):
  1. Depois do upload aparece "Essa mercadoria já entrou no estoque?": `impxml-ja-entrou-nao` (entrada normal) ou `impxml-ja-entrou-sim` (só estoque fiscal). O fornecedor vem preenchido do XML (`entman-fornecedor-*`); `entman-dg-proximo`.
  2. Produtos: uma linha por item do XML (`impxml-prod-linha-{i}`, `-item-fornecedor`, `-qtd-xml`). Vincular: `-busca` (nome ou SKU; opções como "GALAXY A08 - 128 GB (Novo)") ou `-cadastrar`. Após vincular aparecem `-imei`*, `-imei2`, `-numero-serie`, `-bateria`* (%), `-caixa-sim`/`-caixa-nao`, `-garantia`, `-estoque`* (aparelho de troca com cliente, D&D, emprestado para cliente, Loja, Manutenção, manutenção aparelhos de credito/ comprados, manutenção aparelhos de garantia, PEU PHONE, Reserva, TROCA), `-qtd` (travada na qtd do XML), `-cor`*, `-ncm`, `-cest`, `-obrigatorios` (o que falta) e `-confirmar`.
  3. **Cada "Confirmar" adiciona UMA unidade** em "Produtos adicionados" (`impxml-prod-adicionado-row`, `-remover`); IMEI e bateria limpam, estoque e cor ficam. 50 unidades = 50 confirmações. `impxml-prod-proximo` só libera com todas.
  4. Cancelar: `impxml-prod-cancelar` → diálogo "Cancelar importação de XML?" → `operacao-em-andamento-cancelar`. O rascunho some (`impxml-sem-draft` volta).
- O XML de alguns fornecedores traz IMEIs em `infAdProd` ("N. de Serie: ..."); na nota da Gazin vieram 26 de 50. O app já preenche esses.
- Executor `lancar_entrada_tenfront` (`apps/agent/src/jobs/tenfront-entrada.ts`): faz os passos 1 e 2 e para antes do Pagamento; a pessoa confere, preenche o pagamento e confirma. Verificação: IMEIs no `/v2/estoque-identificado` da loja (gateway `verificar_entrada`).
