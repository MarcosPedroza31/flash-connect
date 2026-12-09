# Próximos passos

## Para concluir a Fase 1
- [ ] Criar o projeto Supabase do Flash Connect e aplicar as migrações.
- [ ] Publicar o app na Netlify com as variáveis do Supabase.
- [ ] Cadastrar o proprietário, as lojas e a equipe.
- [ ] Editar cargos e permissões pela tela do Admin (hoje é leitura da matriz).

## O que preciso de cada sistema (antes de qualquer integração real)
| Sistema | Pedido |
|---|---|
| Tenfront | Documentação da API de consulta e um token de leitura para o servidor; um usuário exclusivo para a automação de vendas no Mac Mini. |
| Deep CRM | Documentação da API ou chave de integração; regra para ligar um atendimento a uma venda (telefone, CPF ou código). |
| Pedroza Gestão | Aprovação para criar uma visão somente leitura no Supabase `pedroza-gestao`. |
| Facilist | Confirmar se existe API ou exportação oficial; se não, autorização e login para automação. |
| Simulador Móbile | As regras atuais de metas e comissões (planilha ou documento). |
| Mac Mini | Acesso para instalar o agente (Node 22+) e uma sessão de usuário sempre logada. |

## Fase 2 (estoque e vendas)
Conector de leitura do Tenfront, catálogo, scanner (EAN, QR, IMEI com validação), conferência digital, executor `lancar_venda_tenfront` com verificação.
