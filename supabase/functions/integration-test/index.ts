// Edge Function: testa um conector. Na Fase 1 nenhum conector tem credencial,
// então o teste responde honestamente "não configurado". Cada conector real
// ganha seu teste quando a documentação do sistema for validada.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { cors, json } from '../_shared/cors.ts'

const TESTERS: Record<string, () => Promise<{ ok: boolean; message: string }>> = {
  // tenfront: async () => { ... }  // Fase 2, após documentação da API
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const auth = req.headers.get('Authorization') ?? ''
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: allowed } = await user.rpc('tem_permissao', { p_code: 'integracoes.gerir' })
  if (!allowed) return json({ ok: false, message: 'Sem permissão.' }, 403)

  const { key } = await req.json().catch(() => ({ key: '' }))
  const tester = TESTERS[key]
  const result = tester ? await tester() : { ok: false, message: 'Não configurado: nenhuma credencial cadastrada para este conector.' }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  await admin.from('integrations').update({
    last_check_at: new Date().toISOString(),
    last_error: result.ok ? null : result.message,
    status: tester ? (result.ok ? 'ok' : 'erro') : 'nao_configurado',
  }).eq('key', key)
  return json(result)
})
