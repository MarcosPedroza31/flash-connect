// Edge Function: manda a simulação da loja para o RAIO CRM, que cria o lead.
// Segredos no Vault, lidos por crm_config(): crm_url e crm_token (o mesmo token
// usado por crm-distribuicao). Custo, comissão e margem não são enviados.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { cors, json } from '../_shared/cors.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const auth = req.headers.get('Authorization') ?? ''
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: me } = await user.auth.getUser()
  if (!me?.user) return json({ ok: false, message: 'Faça login.' }, 401)
  const { data: pode } = await user.rpc('tem_permissao', { p_code: 'vendas.registrar' })
  if (!pode) return json({ ok: false, message: 'Sem permissão para enviar simulações.' }, 403)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: cfg, error } = await admin.rpc('crm_config')
  if (error) return json({ ok: false, message: 'Não foi possível ler a ligação com o RAIO CRM. Tente de novo.' }, 500)
  const url = cfg?.crm_url, token = cfg?.crm_token
  if (!url || !token) return json({ ok: false, message: 'O RAIO CRM ainda não está ligado a este app.' })

  const b = await req.json().catch(() => ({}))
  const [{ data: loja }, { data: emp }] = await Promise.all([
    user.from('stores').select('name, city').eq('id', String(b.loja_id ?? '')).maybeSingle(),
    user.from('employees').select('full_name').eq('profile_id', me.user.id).eq('active', true).maybeSingle(),
  ])
  if (!loja) return json({ ok: false, message: 'Escolha a loja.' })

  try {
    const r = await fetch(new URL('/functions/v1/receive-lead', url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-crm-token': token },
      body: JSON.stringify({
        store: loja.name, city: loja.city, name: b.nome, phone: b.telefone, summary: b.resumo, total_cents: b.total_cents,
        seller_name: emp?.full_name ?? null, seller_email: me.user.email ?? null,
      }),
      signal: AbortSignal.timeout(15_000),
    })
    const d = await r.json().catch(() => ({}))
    if (r.status === 401) return json({ ok: false, message: 'O RAIO CRM recusou o token. Confira o segredo crm_token.' })
    if (!r.ok) return json({ ok: false, message: d.error ?? 'O RAIO CRM não respondeu. Tente de novo.' })
    return json({ ok: true, novo: Boolean(d.new), conversando: Boolean(d.talking) })
  } catch (e) {
    console.error('crm-simulacao', e)
    return json({ ok: false, message: 'O RAIO CRM não respondeu. Tente de novo.' })
  }
})
