// Edge Function: leitura do Tenfront pela API oficial v2 (somente GET).
// As chaves ficam nos segredos da função (TENFRONT_KEY_*, uma por empresa/loja)
// e nunca saem daqui. Rotas usadas, todas documentadas em
// https://api.tenfront.com/v2/docs: GET /v2/lojas, /v2/atendimentos,
// /v2/estoque-identificado e /v2/estoque-nao-identificado.
//
// Corpo: { acao: 'vendas' } (padrão), { acao: 'estoque', busca: '<nome, SKU ou IMEI>' }
// { acao: 'metas' } (realizado do mês por loja, vendedor e categoria)
// { acao: 'vendedores' } (nomes de vendedor por loja, das vendas do mês)
// ou { acao: 'trocas' } (aparelhos recebidos no mês, valor pago e avarias registradas).
//
// Permissões (aplicadas aqui, não só na tela):
// - dashboard.executivo ou vendas.ver_todas: todas as lojas e vendedores.
// - demais: só as vendas em que o vendedor é o próprio usuário
//   (employees.tenfront_seller_ref). Sem vínculo, nada é devolvido.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { cors, json } from '../_shared/cors.ts'

const BASE = 'https://api.tenfront.com'
const TZ = 'America/Sao_Paulo'
const NOMES: Record<string, string> = { JEQ: 'Jequié', ALV: 'Alves Pereira', IPI: 'Ipiaú', CD: 'Depósito (CD)' }

type Pessoa = { id: string; nome: string } | null
type Linha = { produto_nome?: string | null; product_type?: string | null; quantidade?: number | null; valor_venda_cents?: number | null }
type Atendimento = {
  id: string
  sequencia: number | null
  status: string | null
  modo?: string | null
  loja_id: string
  valor_total_cents: number
  data_venda: string | null
  created_at: string
  cancelado_em?: string | null
  excluido_em?: string | null
  vendedor?: Pessoa
  produtos?: Linha[]
  // deno-lint-ignore no-explicit-any
  trocas?: any[]
  totais?: { lucro_cents?: number; custo_total_cents?: number } | null
}

function keys(): { name: string; token: string }[] {
  return Object.entries(Deno.env.toObject())
    .filter(([k, v]) => /^TENFRONT_KEY/i.test(k) && v)
    .map(([name, token]) => ({ name, token }))
}

async function get(token: string, path: string, params: Record<string, string> = {}) {
  const url = new URL(path, BASE)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
  if (!r.ok) throw new Error(`Tenfront ${path} respondeu ${r.status}`)
  return r.json()
}

function todaySP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
function addDays(d: string, n: number) {
  const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10)
}
function mondayOf(d: string) {
  const dow = new Date(d + 'T12:00:00Z').getUTCDay() // 0 = domingo
  return addDays(d, dow === 0 ? -6 : 1 - dow)
}

// Cache curto por instância para não estourar o limite de 120 chamadas/min.
const cache = new Map<string, { at: number; data: unknown }>()
const TTL = 60_000

function categoria(t?: string | null): 'aparelhos' | 'acessorios' | 'servicos' | 'outros' {
  const x = (t ?? '').toLowerCase()
  if (x.includes('dispositivo') || x.includes('aparelho')) return 'aparelhos'
  if (x.includes('acessorio')) return 'acessorios'
  if (x.includes('servico') || x.includes('peca')) return 'servicos'
  return 'outros'
}

function lojaCodigo(name: string) {
  return name.replace(/^TENFRONT_KEY_?/i, '').toLowerCase()
}

function lojaNome(name: string) {
  return NOMES[name.replace(/^TENFRONT_KEY_?/i, '').toUpperCase()] ?? name
}

// Consulta de estoque e preço em todas as lojas. Custo só com custos.ver.
async function estoque(busca: string, verCusto: boolean) {
  const q = busca.trim()
  const digits = q.replace(/\D/g, '')
  const porImei = /^\d{14,16}$/.test(digits) && digits.length === q.replace(/\s/g, '').length
  const ks = keys()
  const results = await Promise.allSettled(ks.map(async (k) => {
    const loja = lojaNome(k.name)
    const codigo = lojaCodigo(k.name)
    const ident = await get(k.token, '/v2/estoque-identificado', porImei ? { imei: digits, limit: '50' } : { produto: q, limit: '100' })
    // deno-lint-ignore no-explicit-any
    const unidades = (ident.data ?? []).filter((u: any) => !u.excluido_em).map((u: any) => ({
      tipo: 'unidade' as const,
      loja, codigo,
      local: u.local ?? null,
      vendavel: u.local_vendavel ?? null,
      produto: u.produto_nome ?? u.descricao ?? 'Produto',
      sku: u.sku ?? u.item_sku ?? null,
      memoria: u.memoria ?? null,
      cor: u.cor ?? null,
      imei: u.imei_serial ?? null,
      numero_serie: u.numero_serie ?? null,
      bateria_pct: u.bateria_pct ?? null,
      situacao: u.situacao ?? null,
      preco_varejo_cents: u.preco_varejo_cents ?? u.preco_venda_unidade_cents ?? null,
      preco_atacado_cents: u.preco_atacado_cents ?? null,
      custo_cents: verCusto ? (u.custo_cents ?? null) : undefined,
      quantidade: u.quantidade ?? 1,
    }))
    let saldos: typeof unidades = []
    if (!porImei) {
      const ni = await get(k.token, '/v2/estoque-nao-identificado', { produto: q, limit: '100' })
      // deno-lint-ignore no-explicit-any
      saldos = (ni.data ?? []).filter((x: any) => (x.saldo ?? 0) > 0).map((x: any) => ({
        tipo: 'saldo' as const, loja, codigo, local: null, vendavel: null,
        produto: x.produto_nome ?? x.descricao ?? 'Produto', sku: x.sku ?? null, memoria: x.memoria ?? null, cor: null,
        imei: null, numero_serie: null, bateria_pct: null, situacao: null,
        preco_varejo_cents: x.preco_varejo_cents ?? null, preco_atacado_cents: x.preco_atacado_cents ?? null,
        custo_cents: verCusto ? (x.custo_medio_cents ?? null) : undefined,
        quantidade: x.saldo,
      }))
    }
    return [...unidades, ...saldos]
  }))
  const erros = results.flatMap((r, i) => (r.status === 'rejected' ? [`${lojaNome(ks[i].name)}: ${(r.reason as Error).message}`] : []))
  const itens = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  return { ok: true, busca: q, por_imei: porImei, atualizado_em: new Date().toISOString(), erros, itens }
}

async function loadStore(k: { name: string; token: string }, from: string, to: string) {
  const ck = `${k.name}|${from}|${to}`
  const hit = cache.get(ck)
  if (hit && Date.now() - hit.at < TTL) return hit.data as { loja: { id: string; nome: string; codigo: string }; vendas: Atendimento[] }

  const lojas = await get(k.token, '/v2/lojas')
  const l = lojas?.data?.[0]
  // Nome pelo sufixo do segredo: no Tenfront duas lojas têm o mesmo nome fantasia.
  const loja = { id: l?.id ?? k.name, nome: lojaNome(k.name), codigo: lojaCodigo(k.name) }
  const vendas: Atendimento[] = []
  let cursor: string | null = null
  for (let page = 0; page < 25; page++) {
    const params: Record<string, string> = { data_venda_inicial: from, data_venda_final: to, concluida: 'sim', limit: '200' }
    if (cursor) params.cursor = cursor
    const res = await get(k.token, '/v2/atendimentos', params)
    vendas.push(...(res.data ?? []))
    if (!res.page_info?.has_next || !res.page_info?.cursor) break
    cursor = res.page_info.cursor
  }
  const data = { loja, vendas }
  cache.set(ck, { at: Date.now(), data })
  return data
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const auth = req.headers.get('Authorization') ?? ''
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: me } = await user.auth.getUser()
  if (!me?.user) return json({ ok: false, message: 'Faça login.' }, 401)

  const [{ data: exec }, { data: todas }] = await Promise.all([
    user.rpc('tem_permissao', { p_code: 'dashboard.executivo' }),
    user.rpc('tem_permissao', { p_code: 'vendas.ver_todas' }),
  ])
  const verTudo = Boolean(exec || todas)

  const body = await req.json().catch(() => ({}))
  if (body?.acao === 'estoque') {
    const [{ data: podeEstoque }, { data: verCusto }] = await Promise.all([
      user.rpc('tem_permissao', { p_code: 'estoque.consultar' }),
      user.rpc('tem_permissao', { p_code: 'custos.ver' }),
    ])
    if (!podeEstoque) return json({ ok: false, message: 'Sem permissão para consultar estoque.' }, 403)
    const busca = String(body.busca ?? '').slice(0, 80)
    if (busca.trim().length < 2) return json({ ok: false, message: 'Digite pelo menos 2 caracteres.' })
    if (!keys().length) return json({ ok: false, code: 'sem_chave', message: 'Nenhuma chave do Tenfront cadastrada nos segredos da função.' })
    return json(await estoque(busca, Boolean(verCusto)))
  }
  let sellerRef: string | null = null
  if (!verTudo) {
    const { data: emp } = await user.from('employees').select('tenfront_seller_ref').eq('profile_id', me.user.id).eq('active', true).maybeSingle()
    sellerRef = emp?.tenfront_seller_ref ?? null
    if (!sellerRef) return json({ ok: false, code: 'sem_vinculo', message: 'Seu cadastro ainda não está vinculado ao seu usuário de vendedor no Tenfront. Peça ao administrador para vincular.' })
  }

  const ks = keys()
  if (!ks.length) return json({ ok: false, code: 'sem_chave', message: 'Nenhuma chave do Tenfront cadastrada nos segredos da função.' })

  const hoje = todaySP()
  const inicioMes = hoje.slice(0, 8) + '01'
  const inicioSemana = mondayOf(hoje)
  const from = inicioSemana < inicioMes ? inicioSemana : inicioMes

  const results = await Promise.allSettled(ks.map((k) => loadStore(k, from, hoje)))
  const erros = results.flatMap((r, i) => (r.status === 'rejected' ? [`${ks[i].name}: ${(r.reason as Error).message}`] : []))
  const lojas = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))

  if (body?.acao === 'vendedores') {
    // Vendedores como aparecem no Tenfront, tirados das vendas do mês de cada loja.
    const porLoja: Record<string, string[]> = {}
    for (const s of lojas) {
      const nomes = new Set<string>()
      for (const a of s.vendas) if (a.vendedor?.nome && (!sellerRef || a.vendedor.id === sellerRef)) nomes.add(a.vendedor.nome)
      porLoja[s.loja.codigo] = [...nomes].sort((x, y) => x.localeCompare(y))
    }
    return json({ ok: true, vendedores: porLoja })
  }

  if (body?.acao === 'trocas') {
    // Toda linha de troca do mês (venda com troca e compras da loja), com o valor
    // pago (proposta_cents) e as avarias registradas no aparelho.
    const out = []
    const vistos = new Set<string>()
    for (const s of lojas) for (const a of s.vendas) {
      if (vistos.has(a.id) || a.excluido_em || a.cancelado_em || a.status === 'cancelado' || !a.data_venda || a.data_venda < inicioMes) continue
      if (sellerRef && a.vendedor?.id !== sellerRef) continue
      vistos.add(a.id)
      for (const t of a.trocas ?? []) {
        out.push({
          id: t.id ?? `${a.id}-${out.length}`,
          loja: s.loja.nome, codigo: s.loja.codigo,
          atendimento: a.sequencia, data: a.data_venda, modo: a.modo ?? null,
          vendedor: a.vendedor?.nome ?? null,
          produto: t.produto_nome ?? t.descricao ?? 'Aparelho', memoria: t.memoria ?? null, cor: t.cor ?? null,
          categoria: t.categoria ?? null, imei: t.imei_serial ?? t.numero_serie ?? null, bateria_pct: t.bateria_pct ?? null,
          pago_cents: t.proposta_cents ?? (t.preco_unitario_cents != null ? t.preco_unitario_cents * (t.quantidade ?? 1) : null),
          // deno-lint-ignore no-explicit-any
          avarias: (t.avarias ?? []).map((v: any) => ({ nome: v.nome ?? '', valor_desconto_cents: v.valor_desconto_cents ?? null })),
        })
      }
    }
    out.sort((x, y) => (y.data ?? '').localeCompare(x.data ?? '') || (y.atendimento ?? 0) - (x.atendimento ?? 0))
    return json({ ok: true, escopo: verTudo ? 'todas' : 'proprias', atualizado_em: new Date().toISOString(), mes: inicioMes, hoje, erros, trocas: out })
  }

  const seen = new Set<string>()
  type Row = { loja: string; codigo: string; a: Atendimento }
  const rows: Row[] = []
  for (const s of lojas) for (const a of s.vendas) {
    // Como no relatório de vendas do Tenfront: só atendimentos de venda (venda_apenas e upgrade).
    if (a.modo && a.modo !== 'venda_apenas' && a.modo !== 'upgrade') continue
    if (seen.has(a.id) || a.excluido_em || a.cancelado_em || a.status === 'cancelado' || !a.data_venda) continue
    if (sellerRef && a.vendedor?.id !== sellerRef) continue
    seen.add(a.id); rows.push({ loja: s.loja.nome, codigo: s.loja.codigo, a })
  }

  const sum = (rs: Row[]) => rs.reduce((t, r) => t + (r.a.valor_total_cents ?? 0), 0)
  const periodo = (de: string) => {
    const rs = rows.filter((r) => r.a.data_venda! >= de)
    const total = sum(rs)
    const out: Record<string, unknown> = { de, ate: hoje, total_cents: total, vendas: rs.length, ticket_medio_cents: rs.length ? Math.round(total / rs.length) : 0 }
    if (verTudo) out.lucro_cents = rs.reduce((t, r) => t + (r.a.totais?.lucro_cents ?? 0), 0)
    return out
  }
  const mes = rows.filter((r) => r.a.data_venda! >= inicioMes)

  const porDia: { dia: string; total_cents: number }[] = []
  for (let d = inicioMes; d <= hoje; d = addDays(d, 1)) porDia.push({ dia: d, total_cents: sum(mes.filter((r) => r.a.data_venda === d)) })

  const group = (rs: Row[], key: (r: Row) => string) => {
    const m = new Map<string, { nome: string; total_cents: number; vendas: number }>()
    for (const r of rs) { const k = key(r); const g = m.get(k) ?? { nome: k, total_cents: 0, vendas: 0 }; g.total_cents += r.a.valor_total_cents ?? 0; g.vendas++; m.set(k, g) }
    return [...m.values()].sort((a, b) => b.total_cents - a.total_cents)
  }

  if (body?.acao === 'metas') {
    // Realizado do mês por loja / vendedor / categoria, pela linha de produto vendida.
    type Acc = { qtd: number; receita_cents: number }
    const zero = () => ({ aparelhos: { qtd: 0, receita_cents: 0 }, acessorios: { qtd: 0, receita_cents: 0 }, servicos: { qtd: 0, receita_cents: 0 }, outros: { qtd: 0, receita_cents: 0 } } as Record<string, Acc>)
    const porLoja: Record<string, { nome: string; cat: Record<string, Acc> }> = {}
    const porVendedor: Record<string, { id: string; nome: string; loja: string; cat: Record<string, Acc> }> = {}
    const tipos = new Set<string>()
    for (const r of mes) {
      const L = (porLoja[r.codigo] ??= { nome: r.loja, cat: zero() })
      const vid = r.a.vendedor?.id ?? 'sem'
      const V = (porVendedor[vid + '|' + r.codigo] ??= { id: vid, nome: r.a.vendedor?.nome ?? 'Sem vendedor', loja: r.codigo, cat: zero() })
      for (const p of r.a.produtos ?? []) {
        tipos.add(p.product_type ?? '')
        const c = categoria(p.product_type)
        const q = p.quantidade ?? 1, v = p.valor_venda_cents ?? 0
        L.cat[c].qtd += q; L.cat[c].receita_cents += v
        V.cat[c].qtd += q; V.cat[c].receita_cents += v
      }
    }
    return json({ ok: true, escopo: verTudo ? 'todas' : 'proprias', atualizado_em: new Date().toISOString(), mes: inicioMes, hoje, erros,
      por_loja: porLoja, por_vendedor: Object.values(porVendedor), tipos: [...tipos] })
  }

  const ultimas = rows
    .filter((r) => r.a.data_venda === hoje)
    .sort((a, b) => b.a.created_at.localeCompare(a.a.created_at))
    .slice(0, 20)
    .map((r) => ({
      id: r.a.id,
      sequencia: r.a.sequencia,
      loja: r.loja,
      vendedor: r.a.vendedor?.nome ?? null,
      criado_em: r.a.created_at,
      total_cents: r.a.valor_total_cents,
      produtos: (r.a.produtos ?? []).map((p) => p.produto_nome).filter(Boolean).join(', '),
    }))

  return json({
    ok: true,
    escopo: verTudo ? 'todas' : 'proprias',
    atualizado_em: new Date().toISOString(),
    lojas_lidas: lojas.map((s) => s.loja.nome),
    erros,
    hoje: periodo(hoje),
    semana: periodo(inicioSemana),
    mes: periodo(inicioMes),
    por_dia: porDia,
    por_loja: verTudo ? group(mes, (r) => r.loja) : [],
    por_vendedor: verTudo ? group(mes, (r) => r.a.vendedor?.nome ?? 'Sem vendedor') : [],
    ultimas,
  })
})
