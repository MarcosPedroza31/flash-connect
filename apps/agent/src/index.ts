// Flash Connect Agent (Mac Mini)
// - Conexão SEMPRE iniciada pelo agente (o Mac Mini não fica exposto na internet).
// - Fala apenas com a Edge Function agent-gateway, autenticado por token próprio.
// - O token fica no Keychain do macOS (lido via `security`), nunca em arquivo.
// - Só executa os tipos de tarefa registrados em ./jobs. Nada de comandos arbitrários.
import { execFileSync } from 'node:child_process'
import { executors } from './jobs/index.ts'

const VERSION = '0.2.0'
const GATEWAY = process.env.FC_GATEWAY_URL // ex.: https://<projeto>.supabase.co/functions/v1/agent-gateway
const POLL_MS = Number(process.env.FC_POLL_MS ?? 5000)
const HEARTBEAT_MS = 30_000

function readToken(): string {
  if (process.env.FC_AGENT_TOKEN) return process.env.FC_AGENT_TOKEN // só para desenvolvimento
  return execFileSync('security', ['find-generic-password', '-s', 'flash-connect-agent', '-w']).toString().trim()
}

async function call(action: string, body: Record<string, unknown> = {}) {
  const res = await fetch(GATEWAY!, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-agent-token': TOKEN },
    body: JSON.stringify({ action, ...body }),
  })
  if (!res.ok) throw new Error(`${action}: HTTP ${res.status}`)
  return res.json()
}

const log = (msg: string, extra?: unknown) => console.log(JSON.stringify({ t: new Date().toISOString(), msg, extra }))

if (!GATEWAY) { console.error('Defina FC_GATEWAY_URL'); process.exit(1) }
const TOKEN = readToken()
const EXECUTORS = executors(call)
let paused = false

async function heartbeat() {
  try { paused = (await call('heartbeat', { version: VERSION })).paused } catch (e) { log('heartbeat falhou', String(e)) }
}

async function tick() {
  if (paused) return
  const { job } = await call('claim')
  if (!job) return
  const exec = EXECUTORS[job.job_type]
  if (!exec) {
    // Não deveria acontecer: o gateway só entrega tipos que o agente declarou.
    await call('report', { job_id: job.id, outcome: 'falha', summary: `Tipo de tarefa sem executor: ${job.job_type}` })
    return
  }
  log('executando', { id: job.id, tipo: job.job_type, status: job.status })
  try {
    const r = job.status === 'aguardando_verificacao' ? await exec.verify(job) : await exec.run(job)
    await call('report', { job_id: job.id, ...r })
    log('resultado', { id: job.id, outcome: r.outcome })
  } catch (e) {
    // Erro inesperado no meio de uma escrita = resultado INCERTO. Nunca repetir sem conferir.
    await call('report', { job_id: job.id, outcome: exec.writes ? 'incerto' : 'falha', summary: String(e).slice(0, 300) })
    log('erro', String(e))
  }
}

await heartbeat()
setInterval(heartbeat, HEARTBEAT_MS)
for (;;) {
  try { await tick() } catch (e) { log('ciclo falhou', String(e)) }
  await new Promise((r) => setTimeout(r, POLL_MS))
}
