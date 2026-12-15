// Edge Function: notificações push no celular (Web Push para o PWA instalado).
//
// Chamada pelo pg_cron a cada 5 minutos ({ acao: 'tick' } com o cabeçalho
// x-cron-secret = segredo notificar_cron_secret do Vault). Em cada rodada:
//  - vendas novas no Tenfront (GET /v2/atendimentos do dia), uma notificação por venda;
//  - caixas fechados no Tenfront (GET /v2/caixas, status fechado) e envelopes de fechamento
//    lançados no Pedroza Gestão (função de leitura fc_notificacoes);
//  - às 8h: contas a pagar do dia e vencidas (Pedroza Gestão) e contas a receber
//    do dia (GET /v2/contas-a-receber do Tenfront);
//  - às 20h: resumo de vendas do dia por loja.
// `push_events` guarda o que já foi avisado (nunca repete). Na primeira rodada de
// cada dia o que já existe é só marcado como visto, sem avisar.
//
// Pelo app (usuário logado): { acao: 'teste' } manda um push de teste para os
// aparelhos do próprio usuário.
//
// Quem recebe: vendas e resumo de vendas para quem tem dashboard.executivo ou
// vendas.ver_todas; caixa e contas para quem tem dashboard.executivo ou
// financeiro.ver. Cada aparelho escolhe tipos e lojas (push_subscriptions.prefs).
import { createClient } from 'jsr:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { cors, json } from '../_shared/cors.ts'

const TZ = 'America/Sao_Paulo'
const TENFRONT = 'https://api.tenfront.com'
const NOMES: Record<string, string> = { jeq: 'Jequié', alv: 'Alves Pereira', ipi: 'Ipiaú', cd: 'Depósito (CD)', comp: 'Compartilhada' }
const loja = (c: string) => NOMES[c] ?? c.toUpperCase()

type Tipo = 'vendas' | 'resumo_vendas' | 'caixa' | 'contas'
type Msg = { tipo: Tipo; loja: string | null; title: string; body: string; url: string; tag?: string }
type Sub = { id: string; profile_id: string; endpoint: string; p256dh: string; auth: string; prefs: { tipos?: string[]; lojas?: string[] } }

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

// Pedroza Gestão: URL e chave pública (publishable). A chave de leitura da função
// fc_notificacoes fica no Vault, como as chaves VAPID e o segredo do cron.
const PEDROZA_URL = 'https://kvnfplryvrotkvndymwv.supabase.co'
const PEDROZA_PUBLISHABLE = 'sb_publishable_egut7SDN-TYZdNi7KOacyQ_g-Xl_vCP'

type Config = { notificar_cron_secret?: string; vapid_public_key?: string; vapid_private_key?: string; pedroza_notif_key?: string }
let config: Config | null = null
async function carregarConfig(): Promise<Config> {
  if (config) return config
  const { data, error } = await admin.rpc('notificar_config')
  if (error) throw new Error(`config: ${error.message}`)
  config = (data ?? {}) as Config
  if (config.vapid_public_key && config.vapid_private_key) {
    webpush.setVapidDetails('https://flash-connect-zooj.netlify.app', config.vapid_public_key, config.vapid_private_key)
  }
  return config
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
function agoraSP() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false })
    .formatToParts(new Date()).map((x) => [x.type, x.value]))
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) % 24 }
}
const brl = (reais: number) => reais.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const brlCents = (c: number) => brl((c ?? 0) / 100)
const primeiroNome = (s?: string | null) => (s ?? '').split('@')[0].split(/[\s._]/)[0].replace(/^./, (x) => x.toUpperCase())

function tenfrontKeys() {
  return Object.entries(Deno.env.toObject())
    .filter(([k, v]) => /^TENFRONT_KEY_/i.test(k) && v)
    .map(([k, token]) => ({ codigo: k.replace(/^TENFRONT_KEY_/i, '').toLowerCase(), token }))
}
async function tf(token: string, path: string, params: Record<string, string> = {}) {
  const url = new URL(path, TENFRONT)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
  if (!r.ok) throw new Error(`Tenfront ${path} respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.json()
}

async function pedroza(dia: string): Promise<{ pagar: { id: string; desc: string; loja: string; venc: string; valor: number | null; vencida: boolean }[]; envelopes: { id: string; loja: string; em: string; valor: number; por: string; motivo?: string; obs?: string }[] } | null> {
  const chave = (await carregarConfig()).pedroza_notif_key
  if (!chave) return null
  const r = await fetch(`${PEDROZA_URL}/rest/v1/rpc/fc_notificacoes`, {
    method: 'POST',
    headers: { apikey: PEDROZA_PUBLISHABLE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_chave: chave, p_dia: dia }),
  })
  if (!r.ok) throw new Error(`Pedroza Gestão respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.json()
}

// Marca chaves como vistas e devolve só as que eram novas.
async function novas(keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set()
  const { data, error } = await admin.from('push_events').upsert(keys.map((key) => ({ key })), { onConflict: 'key', ignoreDuplicates: true }).select('key')
  if (error) throw new Error(`push_events: ${error.message}`)
  return new Set((data ?? []).map((r) => r.key))
}
async function jaFeito(key: string) {
  const { data } = await admin.from('push_events').select('key').eq('key', key).maybeSingle()
  return Boolean(data)
}

// ---------------------------------------------------------------------------
// Quem recebe
// ---------------------------------------------------------------------------
async function permissoes(): Promise<Map<string, Set<string>>> {
  const [{ data: emps }, { data: rps }, { data: ups }] = await Promise.all([
    admin.from('employees').select('id, profile_id, role_id').eq('active', true).not('profile_id', 'is', null),
    admin.from('role_permissions').select('role_id, permission_code'),
    admin.from('user_permissions').select('employee_id, permission_code, granted'),
  ])
  const out = new Map<string, Set<string>>()
  for (const e of emps ?? []) {
    const s = new Set((rps ?? []).filter((r) => r.role_id === e.role_id).map((r) => r.permission_code))
    for (const u of (ups ?? []).filter((u) => u.employee_id === e.id)) u.granted ? s.add(u.permission_code) : s.delete(u.permission_code)
    out.set(e.profile_id!, s)
  }
  return out
}
function pode(perms: Set<string> | undefined, tipo: Tipo) {
  if (!perms) return false
  if (perms.has('dashboard.executivo')) return true
  if (tipo === 'vendas' || tipo === 'resumo_vendas') return perms.has('vendas.ver_todas')
  return perms.has('financeiro.ver')
}

async function enviar(msgs: Msg[], soPerfil?: string) {
  if (!msgs.length) return { enviados: 0, falhas: 0 }
  let q = admin.from('push_subscriptions').select('id, profile_id, endpoint, p256dh, auth, prefs')
  if (soPerfil) q = q.eq('profile_id', soPerfil)
  const { data: subs } = await q
  if (!subs?.length) return { enviados: 0, falhas: 0 }
  const perms = soPerfil ? null : await permissoes()
  let enviados = 0, falhas = 0
  const historico: { profile_id: string; kind: string; title: string; body: string; link: string }[] = []
  const vistosHist = new Set<string>()
  for (const s of subs as Sub[]) {
    const tipos = s.prefs?.tipos ?? ['vendas', 'resumo_vendas', 'caixa', 'contas']
    const lojas = s.prefs?.lojas ?? []
    for (const m of msgs) {
      if (perms && !pode(perms.get(s.profile_id), m.tipo)) continue
      if (!soPerfil && !tipos.includes(m.tipo)) continue
      if (!soPerfil && m.loja && lojas.length && !lojas.includes(m.loja)) continue
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title: m.title, body: m.body, url: m.url, tag: m.tag }),
          { TTL: 60 * 60 * 6, urgency: 'high' },
        )
        enviados++
        await admin.from('push_subscriptions').update({ last_ok_at: new Date().toISOString(), failures: 0 }).eq('id', s.id)
      } catch (e) {
        falhas++
        const code = (e as { statusCode?: number }).statusCode
        // 404/410: o aparelho cancelou a inscrição (app removido ou permissão retirada).
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id)
        else console.error('push falhou', code, (e as Error).message)
      }
      const hk = `${s.profile_id}|${m.title}|${m.body}`
      if (!soPerfil && !vistosHist.has(hk)) { vistosHist.add(hk); historico.push({ profile_id: s.profile_id, kind: `push.${m.tipo}`, title: m.title, body: m.body, link: m.url }) }
    }
  }
  if (historico.length) await admin.from('notifications').insert(historico)
  return { enviados, falhas }
}

// ---------------------------------------------------------------------------
// Fontes
// ---------------------------------------------------------------------------
type Atendimento = {
  id: string; sequencia: number | null; status?: string | null; modo?: string | null
  valor_total_cents: number; data_venda: string | null; created_at: string
  cancelado_em?: string | null; excluido_em?: string | null
  vendedor?: { nome?: string } | null; produtos?: { produto_nome?: string | null }[]
}

async function vendasDoDia(dia: string) {
  const ks = tenfrontKeys()
  const res = await Promise.allSettled(ks.map(async (k) => {
    const out: Atendimento[] = []
    let cursor: string | null = null
    for (let p = 0; p < 10; p++) {
      const params: Record<string, string> = { data_venda_inicial: dia, data_venda_final: dia, concluida: 'sim', limit: '200' }
      if (cursor) params.cursor = cursor
      const r = await tf(k.token, '/v2/atendimentos', params)
      out.push(...(r.data ?? []))
      if (!r.page_info?.has_next || !r.page_info?.cursor) break
      cursor = r.page_info.cursor
    }
    const validas = out.filter((a) => !a.excluido_em && !a.cancelado_em && a.status !== 'cancelado' && (!a.modo || a.modo === 'venda_apenas' || a.modo === 'upgrade'))
    return { codigo: k.codigo, vendas: validas }
  }))
  const erros = res.flatMap((r, i) => (r.status === 'rejected' ? [`${ks[i].codigo}: ${(r.reason as Error).message}`] : []))
  return { lojas: res.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])), erros }
}

async function vendasNovas(dia: string): Promise<{ msgs: Msg[]; erros: string[]; porLoja: { codigo: string; total: number; qtd: number }[] }> {
  const { lojas, erros } = await vendasDoDia(dia)
  const msgs: Msg[] = []
  for (const l of lojas) {
    const semente = `seed:vendas:${l.codigo}:${dia}`
    const primeira = !(await jaFeito(semente))
    const keys = l.vendas.map((a) => `venda:${a.id}`)
    const n = await novas(keys)
    if (primeira) { await novas([semente]); continue }
    for (const a of l.vendas) {
      if (!n.has(`venda:${a.id}`)) continue
      const itens = (a.produtos ?? []).map((p) => p.produto_nome).filter(Boolean)
      msgs.push({
        tipo: 'vendas', loja: l.codigo, url: '/',
        title: `Venda · ${loja(l.codigo)} · ${brlCents(a.valor_total_cents)}`,
        body: [a.vendedor?.nome ? primeiroNome(a.vendedor.nome) : null, itens.slice(0, 2).join(', ') + (itens.length > 2 ? ` e mais ${itens.length - 2}` : ''), a.sequencia ? `#${a.sequencia}` : null].filter(Boolean).join(' · '),
      })
    }
  }
  const porLoja = lojas.map((l) => ({ codigo: l.codigo, total: l.vendas.reduce((t, a) => t + (a.valor_total_cents ?? 0), 0), qtd: l.vendas.length }))
  return { msgs, erros, porLoja }
}

// Caixas do Tenfront (GET /v2/caixas): um por dia de operação. O fechamento vem em
// fechado_em / fechado_por / saldo_fechamento_cents e, congelados no fechamento, os
// recebimentos por forma de pagamento. O caixa de um dia pode ser fechado dias depois,
// então vale a data do fechamento (últimas 36 horas), não a data de operação.
const FORMAS: Record<string, string> = { cartao: 'Cartão', dinheiro: 'Dinheiro', pix: 'Pix' }
const dataBR = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`
async function caixasFechados(dia: string): Promise<{ msgs: Msg[]; erros: string[] }> {
  const ks = tenfrontKeys().filter((k) => k.codigo !== 'cd')
  const msgs: Msg[] = []
  const erros: string[] = []
  const limite = Date.now() - 36 * 3600_000
  for (const k of ks) {
    try {
      const r = await tf(k.token, '/v2/caixas', { status: 'fechado', limit: '10' })
      // deno-lint-ignore no-explicit-any
      const recentes = (r.data ?? []).filter((c: any) => c.status === 'fechado' && c.fechado_em && Date.parse(c.fechado_em) >= limite)
      const semente = `seed:caixa:${k.codigo}:${dia}`
      const primeira = !(await jaFeito(semente))
      // deno-lint-ignore no-explicit-any
      const n = await novas(recentes.map((c: any) => `caixa:${c.id}:${c.fechado_em}`))
      if (primeira) { await novas([semente]); continue }
      for (const c of recentes) {
        if (!n.has(`caixa:${c.id}:${c.fechado_em}`)) continue
        // deno-lint-ignore no-explicit-any
        const formas = (c.recebimentos ?? []).filter((x: any) => x.bruto_cents).map((x: any) => `${FORMAS[x.forma] ?? x.forma} ${brlCents(x.bruto_cents)}`)
        msgs.push({
          tipo: 'caixa', loja: k.codigo, url: '/',
          title: `Caixa fechado · ${loja(k.codigo)}${c.saldo_fechamento_cents != null ? ` · ${brlCents(c.saldo_fechamento_cents)}` : ''}`,
          body: [c.data_operacional ? `Dia ${dataBR(c.data_operacional)}` : null, c.fechado_por?.nome ? `por ${primeiroNome(c.fechado_por.nome)}` : null, formas.join(' · ') || null, c.observacao_fechamento || null].filter(Boolean).join(' · '),
        })
      }
    } catch (e) { erros.push(`caixas ${k.codigo}: ${(e as Error).message}`) }
  }
  return { msgs, erros }
}

async function envelopes(dia: string, pg: Awaited<ReturnType<typeof pedroza>>): Promise<Msg[]> {
  if (!pg) return []
  const semente = `seed:env:${dia}`
  const primeira = !(await jaFeito(semente))
  const n = await novas(pg.envelopes.map((e) => `env:${e.id}`))
  if (primeira) { await novas([semente]); return [] }
  return pg.envelopes.filter((e) => n.has(`env:${e.id}`)).map((e) => ({
    tipo: 'caixa' as const, loja: e.loja, url: '/',
    title: `Fechamento de caixa · ${loja(e.loja)}`,
    body: [`Envelope ${brl(e.valor ?? 0)}`, e.por ? `por ${primeiroNome(e.por)}` : null, e.motivo || e.obs || null].filter(Boolean).join(' · '),
  }))
}

async function contasDoDia(dia: string, pg: Awaited<ReturnType<typeof pedroza>>): Promise<{ msgs: Msg[]; erros: string[] }> {
  const erros: string[] = []
  const msgs: Msg[] = []
  if (pg) {
    const hoje = pg.pagar.filter((p) => !p.vencida)
    const venc = pg.pagar.filter((p) => p.vencida)
    const soma = (xs: typeof hoje) => xs.reduce((t, p) => t + (p.valor ?? 0), 0)
    const semValor = hoje.filter((p) => p.valor == null).length
    if (hoje.length || venc.length) {
      const linhas = hoje.slice(0, 4).map((p) => `${p.desc}${p.valor != null ? ` ${brl(p.valor)}` : ''}`)
      msgs.push({
        tipo: 'contas', loja: null, url: '/',
        title: `A pagar hoje: ${brl(soma(hoje))} (${hoje.length} ${hoje.length === 1 ? 'conta' : 'contas'})`,
        body: [linhas.join(' · ') + (hoje.length > 4 ? ` e mais ${hoje.length - 4}` : ''), semValor ? `${semValor} sem valor definido` : null, venc.length ? `Vencidas em aberto: ${venc.length} (${brl(soma(venc))})` : null].filter(Boolean).join('\n'),
        tag: `pagar-${dia}`,
      })
    }
  }
  // Contas a receber do dia no Tenfront (cartão a compensar, crediário...).
  const porLoja: { codigo: string; total: number; qtd: number }[] = []
  for (const k of tenfrontKeys()) {
    try {
      // data_inicial/data_final filtram o vencimento (docs da API v2).
      // deno-lint-ignore no-explicit-any
      const todos: any[] = []
      let cursor: string | null = null
      for (let p = 0; p < 10; p++) {
        const params: Record<string, string> = { data_inicial: dia, data_final: dia, status: 'pendente', limit: '200' }
        if (cursor) params.cursor = cursor
        const r = await tf(k.token, '/v2/contas-a-receber', params)
        todos.push(...(r.data ?? []))
        if (!r.page_info?.has_next || !r.page_info?.cursor) break
        cursor = r.page_info.cursor
      }
      const itens = todos.filter((x) => String(x.vencimento ?? '').slice(0, 10) === dia && x.status === 'pendente')
      // deno-lint-ignore no-explicit-any
      const total = itens.reduce((t: number, x: any) => t + (x.saldo_cents ?? x.valor_cents ?? 0), 0)
      if (itens.length) porLoja.push({ codigo: k.codigo, total, qtd: itens.length })
    } catch (e) { erros.push(`receber ${k.codigo}: ${(e as Error).message}`) }
  }
  if (porLoja.length) {
    const total = porLoja.reduce((t, l) => t + l.total, 0)
    msgs.push({ tipo: 'contas', loja: null, url: '/', title: `A receber hoje: ${brlCents(total)}`, body: porLoja.map((l) => `${loja(l.codigo)} ${brlCents(l.total)} (${l.qtd})`).join(' · '), tag: `receber-${dia}` })
  }
  return { msgs, erros }
}

// ---------------------------------------------------------------------------
async function tick() {
  const { dia, hora } = agoraSP()
  const erros: string[] = []
  const msgs: Msg[] = []

  const v = await vendasNovas(dia).catch((e) => { erros.push(`vendas: ${(e as Error).message}`); return null })
  if (v) { msgs.push(...v.msgs); erros.push(...v.erros) }

  const c = await caixasFechados(dia)
  msgs.push(...c.msgs); erros.push(...c.erros)

  const pg = await pedroza(dia).catch((e) => { erros.push(`pedroza: ${(e as Error).message}`); return null })
  msgs.push(...(await envelopes(dia, pg)))

  // Resumos só contam como enviados se já houver algum aparelho inscrito.
  const { count: inscritos } = await admin.from('push_subscriptions').select('id', { count: 'exact', head: true })

  if (inscritos && hora >= 8 && (await novas([`contas:${dia}`])).size) {
    const ct = await contasDoDia(dia, pg)
    msgs.push(...ct.msgs); erros.push(...ct.erros)
  }

  if (inscritos && hora >= 20 && v && (await novas([`resumo_vendas:${dia}`])).size) {
    const lojas = v.porLoja.filter((l) => l.qtd > 0)
    const total = lojas.reduce((t, l) => t + l.total, 0)
    msgs.push({ tipo: 'resumo_vendas', loja: null, url: '/', title: `Vendas de hoje: ${brlCents(total)}`, body: lojas.map((l) => `${loja(l.codigo)} ${brlCents(l.total)} (${l.qtd})`).join(' · ') || 'Nenhuma venda registrada hoje.', tag: `resumo-${dia}` })
  }

  const r = await enviar(msgs)
  if (erros.length) console.error('erros', erros)
  return { ok: true, dia, hora, mensagens: msgs.length, ...r, erros }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const body = await req.json().catch(() => ({}))
  const cron = req.headers.get('x-cron-secret')
  const segredo = (await carregarConfig()).notificar_cron_secret

  if (cron && segredo && cron === segredo) {
    if (body?.acao === 'diag') {
      // Amostra crua das rotas usadas, para conferir os campos.
      const k = tenfrontKeys().find((x) => x.codigo === (body.loja ?? 'jeq')) ?? tenfrontKeys()[0]
      const { dia } = agoraSP()
      const out: Record<string, unknown> = {}
      for (const [nome, path, params] of [
        ['caixas', '/v2/caixas', { status: 'fechado', limit: '2' }],
        ['receber', '/v2/contas-a-receber', { data_inicial: dia, data_final: dia, status: 'pendente', limit: '2' }],
      ] as [string, string, Record<string, string>][]) {
        out[nome] = await tf(k.token, path, params).catch((e) => ({ erro: (e as Error).message }))
      }
      if (body.openapi) {
        const t = await fetch(`${TENFRONT}/v2/openapi.yaml`).then((r) => r.text()).catch(() => '')
        const pega = (p: string) => { const i = t.indexOf(`\n  ${p}:`); return i < 0 ? null : t.slice(i, i + 6000) }
        out.openapi = { caixas: pega('/v2/caixas'), receber: pega('/v2/contas-a-receber') }
      }
      out.pedroza = await pedroza(dia).then((p) => p && { pagar: p.pagar.length, envelopes: p.envelopes.length }).catch((e) => ({ erro: (e as Error).message }))
      return json(out)
    }
    try { return json(await tick()) } catch (e) { console.error(e); return json({ ok: false, message: (e as Error).message }, 500) }
  }

  // Chamadas do app: usuário logado.
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: me } = await user.auth.getUser()
  if (!me?.user) return json({ ok: false, message: 'Faça login.' }, 401)
  if (body?.acao === 'teste') {
    const r = await enviar([{ tipo: 'vendas', loja: null, url: '/notificacoes', title: 'Flash Connect', body: 'Notificações ativadas neste aparelho.' }], me.user.id)
    return json({ ok: r.enviados > 0, ...r, message: r.enviados ? 'Teste enviado.' : 'Nenhum aparelho inscrito recebeu o teste.' })
  }
  return json({ ok: false, message: 'Ação desconhecida.' }, 400)
})
