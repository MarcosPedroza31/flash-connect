# Implantação

## Estado atual (09/12/2026)
- Supabase: projeto `flash-connect` (ref `xnbgkumjchlieyhazlyz`, região EUA, decisão do dono). Migrações 0001–0004 aplicadas, funções `agent-gateway` e `integration-test` implantadas, 3 lojas e o proprietário cadastrados. Site URL de autenticação: https://flash-connect-zooj.netlify.app
- Netlify: projeto `flash-connect-zooj`, deploy automático da branch `main`. No plano gratuito o Netlify bloqueou builds de repositório privado ("Git contributor não reconhecido"), então o repositório foi tornado público em 09/12/2026 (sem segredos no código; chaves só em variáveis do Netlify/Supabase). Commits saem com o autor MarcosPedroza31.
- Novos usuários: convidar em Authentication → Users → Send invitation; o link abre a tela "Crie sua senha" do app. Depois vincular em `profiles`/`employees` (abaixo).

## 1. Supabase
1. Criar o projeto do Flash Connect (de preferência na região São Paulo).
2. Aplicar `supabase/migrations/*.sql` em ordem.
3. Implantar as Edge Functions `agent-gateway` e `integration-test`.
4. Criar o primeiro usuário (Authentication → Users), depois vincular como proprietário:
   ```sql
   insert into profiles (id, organization_id, full_name, email)
     select '<auth user id>', id, '<nome>', '<email>' from organizations where name = 'Flashop';
   insert into employees (organization_id, profile_id, role_id, full_name)
     select o.id, '<auth user id>', r.id, '<nome>' from organizations o join roles r on r.organization_id = o.id and r.key = 'proprietario';
   ```
5. Ativar MFA (TOTP) em Authentication e exigir para o proprietário.

## 2. App (Netlify)
- O `netlify.toml` na raiz já aponta para `apps/web`.
- Variáveis: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (chave pública). Nunca a service role.

## 3. Mac Mini (Fase 2)
1. Instalar Node 22+ e clonar o repositório em `/Users/Shared/flash-connect`.
2. Gerar um token longo e guardar só no Keychain:
   `security add-generic-password -s flash-connect-agent -a agent -w '<token>'`
3. Registrar o agente com o hash do token:
   `insert into automation_agents (name, token_hash, capabilities) values ('Mac Mini', encode(digest('<token>','sha256'),'hex'), '{}');`
4. Copiar `apps/agent/com.flashop.flashconnect.agent.plist` para `~/Library/LaunchAgents/` e carregar com `launchctl load`.
