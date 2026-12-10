-- O projeto foi criado sem as permissões padrão da API nas tabelas.
-- Concede o acesso básico ao papel "authenticated"; quem decide o que cada
-- pessoa vê ou altera continua sendo o RLS de cada tabela.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
