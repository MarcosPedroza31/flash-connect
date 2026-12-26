// Edge Function: única porta de entrada do Flash Connect Agent (Mac Mini).
// O agente se autentica com um token próprio (Bearer). Só o hash sha256 fica no banco.
// Ações permitidas: heartbeat, claim, report, gravar_distribuicao (preços do Facilist), verificar_venda e
// verificar_entrada (leitura da API do Tenfront
// com a chave da loja, que fica nos segredos e nunca vai para o agente). Nada além disso.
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
    case 'verificar_venda': {
      // Procura no Tenfront o atendimento lançado pelo robô: mesma loja, criado depois do
      // pedido, com todos os IMEIs/SKUs vendidos e os IMEIs recebidos na troca.
      const { data: job } = await admin.from('automation_jobs').select('id, payload, created_at, agent_id, job_type').eq('id', String(body.job_id)).maybeSingle()
      if (!job || job.agent_id !== agent.id || job.job_type !== 'lancar_venda_tenfront') return json({ error: 'job' }, 404)
      const d = job.payload as { loja_codigo: string; itens: { imei?: string; sku?: string }[]; trocas: { imei?: string }[] }
      const key = Deno.env.get(`TENFRONT_KEY_${d.loja_codigo.toUpperCase()}`)
      if (!key) return json({ error: 'sem_chave' }, 500)
      const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(job.created_at))
      const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
      const url = new URL('https://api.tenfront.com/v2/atendimentos')
      for (const [k, v] of Object.entries({ data_venda_inicial: dia, data_venda_final: hoje, concluida: 'sim', limit: '200' })) url.searchParams.set(k, v)
      const r = await fetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } })
      if (!r.ok) return json({ error: `tenfront ${r.status}` }, 502)
      // deno-lint-ignore no-explicit-any
      const lista: any[] = (await r.json()).data ?? []
      const has = (arr: { imei_serial?: string; sku?: string }[] | undefined, x: { imei?: string; sku?: string }) =>
        (arr ?? []).some((p) => (x.imei ? p.imei_serial === x.imei : x.sku ? p.sku === x.sku : false))
      const encontrados = lista
        .filter((a) => !a.cancelado_em && !a.excluido_em && new Date(a.created_at).getTime() >= new Date(job.created_at).getTime() - 60_000)
        .filter((a) => d.itens.every((x) => (!x.imei && !x.sku) || has(a.produtos, x)) && (d.trocas ?? []).every((x) => !x.imei || has(a.trocas, x)))
        .map((a) => ({ id: a.id, sequencia: a.sequencia, valor_total_cents: a.valor_total_cents }))
      return json({ ok: true, encontrados })
    }
    case 'gravar_distribuicao': {
      // Leitura completa do Facilist, feita no Chrome do dono. O banco grava tudo ou nada.
      const { data, error } = await admin.rpc('agent_gravar_distribuicao', { p_agent_id: agent.id, p: body.leitura ?? {} })
      return error ? json({ error: 'gravar_distribuicao' }, 400) : json({ ok: true, ...data })
    }
    case 'verificar_entrada': {
      // Confere se os IMEIs da entrada já estão no estoque identificado da loja.
      const { data: job } = await admin.from('automation_jobs').select('id, payload, agent_id, job_type').eq('id', String(body.job_id)).maybeSingle()
      if (!job || job.agent_id !== agent.id || job.job_type !== 'lancar_entrada_tenfront') return json({ error: 'job' }, 404)
      const d = job.payload as { loja_codigo: string; itens: { unidades?: { imei: string }[] }[] }
      const key = Deno.env.get(`TENFRONT_KEY_${d.loja_codigo.toUpperCase()}`)
      if (!key) return json({ error: 'sem_chave' }, 500)
      const imeis = d.itens.flatMap((i) => (i.unidades ?? []).map((u) => u.imei)).filter(Boolean)
      let achados = 0
      for (const imei of imeis) {
        const url = new URL('https://api.tenfront.com/v2/estoque-identificado')
        url.searchParams.set('imei', imei); url.searchParams.set('limit', '5')
        const r = await fetch(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } })
        if (!r.ok) return json({ error: `tenfront ${r.status}` }, 502)
        // deno-lint-ignore no-explicit-any
        if (((await r.json()).data ?? []).some((u: any) => u.imei_serial === imei && !u.excluido_em)) achados++
      }
      return json({ ok: true, total: imeis.length, achados })
    }
    case 'report': {
      const outcome = String(body.outcome)
      if (!['sucesso', 'verificado', 'nao_encontrado', 'falha', 'incerto', 'aguardando'].includes(outcome)) return json({ error: 'outcome' }, 400)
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
