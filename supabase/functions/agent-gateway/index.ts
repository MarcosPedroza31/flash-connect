// Edge Function: única porta de entrada do Flash Connect Agent (Mac Mini).
// O agente se autentica com um token próprio (Bearer). Só o hash sha256 fica no banco.
// Ações permitidas: heartbeat, claim, report. Nada além disso.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { json } from '../_shared/cors.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  const token = req.headers.get('x-agent-token') ?? ''
  if (token.length < 32) return json({ error: 'unauthorized' }, 401)

  const { data: agent } = await admin.from('automation_agents').select('id, paused').eq('token_hash', await sha256(token)).maybeSingle()
  if (!agent) return json({ error: 'unauthorized' }, 401)

  let body: { action?: string; [k: string]: unknown }
  try { body = await req.json() } catch { return json({ error: 'json' }, 400) }

  switch (body.action) {
    case 'heartbeat': {
      const { data, error } = await admin.rpc('agent_heartbeat', { p_agent_id: agent.id, p_version: String(body.version ?? '') })
      return error ? json({ error: 'heartbeat' }, 500) : json({ ok: true, paused: data?.paused ?? false })
    }
    case 'claim': {
      const { data, error } = await admin.rpc('agent_claim_job', { p_agent_id: agent.id, p_lock_seconds: 300 })
      if (error) return json({ error: 'claim' }, 500)
      return json({ job: data && data.id ? data : null })
    }
    case 'report': {
      const outcome = String(body.outcome)
      if (!['sucesso', 'verificado', 'nao_encontrado', 'falha', 'incerto'].includes(outcome)) return json({ error: 'outcome' }, 400)
      const { data, error } = await admin.rpc('agent_report', {
        p_agent_id: agent.id,
        p_job_id: String(body.job_id),
        p_outcome: outcome,
        p_summary: String(body.summary ?? '').slice(0, 500),
        p_external_ref: body.external_ref ? String(body.external_ref).slice(0, 100) : null,
        p_log: body.log ?? null,
      })
      return error ? json({ error: 'report' }, 400) : json({ ok: true, status: data?.status })
    }
    default:
      return json({ error: 'action' }, 400)
  }
})
