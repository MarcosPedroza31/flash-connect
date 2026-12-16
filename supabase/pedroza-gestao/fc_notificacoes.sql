-- Pedroza Gestão (projeto kvnfplryvrotkvndymwv) · leitura para as notificações do Flash Connect
-- Aprovado pelo usuário em 2026-12-15. Não altera nenhuma tabela: só lê `docs`.
-- Devolve, para o dia pedido: contas a pagar em aberto que vencem até esse dia
-- (as vencidas vêm marcadas) e os envelopes de fechamento de caixa do dia.
-- Acesso por chave: a função compara o SHA-256 da chave recebida com o hash abaixo.
-- A chave fica só no Vault do Flash Connect (pedroza_notif_key), lida pela função `notificar`.
create or replace function public.fc_notificacoes(p_chave text, p_dia date)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if encode(extensions.digest(coalesce(p_chave, ''), 'sha256'), 'hex') <> '__HASH_DA_CHAVE__' then
    raise exception 'chave inválida' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'pagar', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'desc', data->>'desc', 'loja', data->>'loja', 'grupo', data->>'grupo',
        'venc', data->>'venc', 'valor', (data->>'valor')::numeric,
        'vencida', (data->>'venc')::date < p_dia) order by data->>'venc')
      from docs
      where col = 'pagar' and coalesce(data->>'status', 'aberto') <> 'pago'
        and data->>'venc' ~ '^\d{4}-\d{2}-\d{2}$' and (data->>'venc')::date <= p_dia), '[]'::jsonb),
    'envelopes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'loja', data->>'loja', 'data', data->>'data', 'em', data->>'em',
        'valor', (data->>'valor')::numeric, 'por', data->>'por', 'obs', data->>'obs', 'motivo', data->>'motivo') order by data->>'em')
      from docs where col = 'env' and data->>'data' = p_dia::text), '[]'::jsonb)
  );
end $$;
revoke execute on function public.fc_notificacoes(text, date) from public;
grant execute on function public.fc_notificacoes(text, date) to anon;
