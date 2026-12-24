// Executor `sincronizar_facilist`: lê os preços da distribuição no Facilist.
//
// Regras:
// - Só leitura: abre o catálogo, uma categoria por vez, e guarda as respostas que a
//   própria tela recebe. Não clica em nada, não busca, não chama fornecedor.
// - Tudo ou nada: se uma categoria não carregar inteira, nada é gravado.
// - Nome de fornecedor nunca vai em `summary` nem em `log` (o gerente vê a fila).
// - Login é feito pela pessoa (npm run entrar-facilist). O robô não digita senha.
// - Perfil do Chrome separado do Tenfront: um não ocupa a janela do outro.
import type { Executor, Gateway, JobResult } from './index.ts'

export const URL_FACILIST = 'https://facilist.com.br/app/catalogo'
export const PERFIL_FACILIST = process.env.FC_FACILIST_PERFIL ?? `${process.env.HOME}/Library/Application Support/flash-connect/facilist-chrome`
const LIMITE_MS = 4 * 60_000 // o robô é um só: não segura as vendas por mais que isto

type Oferta = { produto_id: string; fornecedor_id: string; valor_cents: number; cotado_em: string; origem: string | null; observacao: string | null; esgotado: boolean }
export type Leitura = {
  fornecedores: { id: string; nome: string; local: string | null }[]
  produtos: { id: string; nome: string; categoria: string | null; subcategoria: string | null }[]
  ofertas: Oferta[]
}
type Categoria = { id: string; nome: string; categoria_pai_id: string | null; ativo?: boolean }
export type Pagina = { total?: number; produtos?: any[]; fornecedores?: any[] }

class Falha extends Error {}

/** Junta as páginas do catálogo no formato que o banco grava. */
export function montar(categorias: Categoria[], paginas: Pagina[], contatos: any[]): Leitura {
  const nomeCat = new Map(categorias.map((c) => [c.id, c.nome]))
  const forn = new Map<string, Leitura['fornecedores'][number]>()
  for (const f of [...contatos, ...paginas.flatMap((p) => p.fornecedores ?? [])]) {
    const antes = forn.get(String(f.id))
    forn.set(String(f.id), { id: String(f.id), nome: f.nome ?? antes?.nome ?? '', local: f.local ?? antes?.local ?? null })
  }
  const produtos = new Map<string, Leitura['produtos'][number]>()
  const ofertas = new Map<string, Oferta>()
  for (const p of paginas.flatMap((x) => x.produtos ?? [])) {
    // `divisor` só marca onde a planilha do site põe um separador; o produto tem preço normal.
    for (const o of p.precos ?? []) {
      const valor_cents = Math.round(Number(o.valor) * 100)
      const f = forn.get(String(o.fornecedor_id))
      const datas = [o.atualizado_em, o.confirmado_em].filter(Boolean).map((d: string) => Date.parse(d)).filter((d: number) => !Number.isNaN(d))
      if (!(valor_cents > 0) || o.ativo === false || !f || !datas.length) continue
      if (!f.nome) f.nome = 'Fornecedor sem nome'
      produtos.set(String(p.id), {
        id: String(p.id), nome: String(p.nome).trim(),
        categoria: nomeCat.get(p.categoria_id) ?? null, subcategoria: nomeCat.get(p.subcategoria_id) ?? null,
      })
      ofertas.set(String(o.id), {
        produto_id: String(p.id), fornecedor_id: f.id, valor_cents, cotado_em: new Date(Math.max(...datas)).toISOString(),
        origem: o.origem ?? null, observacao: o.observacao ?? null, esgotado: o.esgotado === true,
      })
    }
  }
  const usados = new Set([...ofertas.values()].map((o) => o.fornecedor_id))
  return { fornecedores: [...forn.values()].filter((f) => usados.has(f.id)), produtos: [...produtos.values()], ofertas: [...ofertas.values()] }
}

export async function lerCatalogo(ctx: any, base = URL_FACILIST, limiteMs = LIMITE_MS): Promise<Leitura> {
  const fim = Date.now() + limiteMs
  const p = await ctx.newPage()
  let categorias: Categoria[] | null = null
  let contatos: any[] = []
  const porCategoria = new Map<string, Map<number, Pagina>>()

  p.on('response', async (r: any) => {
    const url = new URL(r.url())
    if (r.request().method() === 'OPTIONS' || !r.ok()) return
    try {
      if (url.pathname.endsWith('/rest/v1/categorias')) {
        const c = await r.json()
        if (Array.isArray(c) && c.some((x) => 'categoria_pai_id' in x)) categorias = c
      } else if (url.pathname.endsWith('/rpc/fornecedores_catalogo')) {
        const c = await r.json()
        if (Array.isArray(c)) contatos = c
      } else if (url.pathname.endsWith('/rpc/catalogo_publico')) {
        const q = r.request().postDataJSON() ?? {}
        if (!q.p_categoria_id || q.p_subcategoria_id || q.p_busca || q.p_precos_limit) return
        const m = porCategoria.get(q.p_categoria_id) ?? new Map<number, Pagina>()
        porCategoria.set(q.p_categoria_id, m) // antes do await: as páginas chegam juntas
        m.set(q.p_offset ?? 0, await r.json())
      }
    } catch { /* resposta interrompida pela troca de página: a categoria fica incompleta e falha abaixo */ }
  })

  const esperar = async (pronto: () => boolean, ms: number, erro: string) => {
    const ate = Math.min(Date.now() + ms, fim)
    while (!pronto()) {
      if (Date.now() > ate) throw new Falha(erro)
      await p.waitForTimeout(200)
    }
  }
  const completa = (id: string) => {
    const pg = [...(porCategoria.get(id)?.values() ?? [])]
    const total = porCategoria.get(id)?.get(0)?.total
    return total !== undefined && pg.reduce((n, x) => n + (x.produtos?.length ?? 0), 0) >= total
  }

  try {
    await p.goto(base, { waitUntil: 'domcontentloaded' })
    await esperar(() => categorias !== null || !new URL(p.url()).pathname.startsWith('/app'), 30_000, 'O catálogo do Facilist não abriu.')
    if (!new URL(p.url()).pathname.startsWith('/app')) throw new Falha('O Facilist pediu login. Entre na janela do robô (npm run entrar-facilist).')
    const raizes = categorias!.filter((c) => !c.categoria_pai_id && c.ativo !== false)
    for (const c of raizes) {
      await p.goto(`${base}?cat=${encodeURIComponent(c.id)}`, { waitUntil: 'domcontentloaded' })
      await esperar(() => completa(c.id), 45_000, `A categoria ${c.nome} não carregou inteira no Facilist.`)
    }
    return montar(categorias!, [...porCategoria.values()].flatMap((m) => [...m.values()]), contatos)
  } finally {
    await p.close().catch(() => {})
  }
}

export function facilistSync(gateway: Gateway): Executor {
  const run = async (job: { id: string }): Promise<JobResult> => {
    let ctx: any = null
    try {
      const { chromium } = await import('playwright')
      ctx = await chromium.launchPersistentContext(PERFIL_FACILIST, { channel: 'chrome', headless: false, viewport: { width: 1280, height: 860 } })
      const leitura = await lerCatalogo(ctx)
      if (!leitura.ofertas.length) throw new Falha('O Facilist abriu, mas não trouxe nenhum preço.')
      const r = await gateway('gravar_distribuicao', { job_id: job.id, leitura })
      return { outcome: 'verificado', summary: `${r.ofertas} preços de ${r.produtos} produtos atualizados` }
    } catch (e) {
      return { outcome: 'falha', summary: e instanceof Falha ? e.message : `Erro ao ler o Facilist: ${String(e).slice(0, 200)}` }
    } finally {
      await ctx?.close().catch(() => {})
    }
  }
  return { writes: false, run, verify: run }
}
