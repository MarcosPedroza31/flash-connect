// Executor `lancar_venda_tenfront`: preenche o Atendimento completo do Tenfront
// (Dados gerais → Troca → Venda → Brinde → Pagamento) no Chrome do agente.
//
// Regras:
// - Só usa os campos mapeados em docs/automacao-tenfront.md (data-testid do Tenfront).
// - Qualquer divergência ANTES do "Gerar nota" (loja errada, cliente não achado,
//   preço diferente, saldo não fecha) => 'falha': nada foi gravado.
// - Modo "parar" (padrão): preenche tudo e deixa a tela aberta para uma pessoa
//   conferir e clicar em Gerar nota. O robô nunca clica.
// - Modo "gerar": clica em Gerar nota UMA vez. Depois disso, qualquer erro é 'incerto'.
// - A confirmação é sempre pela leitura da API (gateway `verificar_venda`).
// - Login no Tenfront é feito pela pessoa, na janela do agente. O robô não digita senha.
import type { Executor, Gateway, JobResult } from './index.ts'

type Item = { imei?: string | null; sku?: string | null; nome: string; valor_cents: number; desconto_cents?: number }
type Troca = { produto: string; categoria?: string; cor?: string | null; imei?: string | null; estoque?: string; avarias?: string[]; proposta_cents: number }
type Pagamento = { forma: 'Dinheiro' | 'Pix' | 'TED' | 'Cartão'; valor_cents: number; maquina?: string; bandeira?: string; parcelas?: string }
type Payload = {
  sale_request_id: string; loja_codigo: string; loja_nome: string
  cliente: { documento: string; nome?: string }; vendedor: string; intencao: 'comprar' | 'upgrade'
  itens: Item[]; trocas: Troca[]; pagamentos: Pagamento[]; total_cents: number; troca_cents: number
}

// Nome da loja como aparece no menu do usuário do Tenfront.
const LOJA_TENFRONT: Record<string, string> = { jeq: 'FLASHOP JEQUIÉ-BA', alv: 'FLASHOP ALVES PEREIRA', ipi: 'FLASHOP IPIAÚ-BA' }
const URL_NOVO = 'https://app.tenfront.com/atendimento?novo=true'
const MODO = (process.env.FC_TENFRONT_MODO ?? 'parar') as 'parar' | 'gerar'
const PERFIL = process.env.FC_TENFRONT_PERFIL ?? `${process.env.HOME}/Library/Application Support/flash-connect/tenfront-chrome`

class Falha extends Error {}
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const cents = (s: string) => Math.round(Number(s.replace(/[^\d,]/g, '').replace(',', '.')) * 100)

// deno-lint-ignore no-explicit-any
type Page = any
let ctx: any = null

async function browser() {
  if (ctx) return ctx
  const { chromium } = await import('playwright')
  ctx = await chromium.launchPersistentContext(PERFIL, { channel: 'chrome', headless: false, viewport: { width: 1280, height: 860 } })
  ctx.on('close', () => { ctx = null })
  return ctx
}

const tid = (p: Page, id: string) => p.locator(`[data-testid="${id}"]`)

async function escolher(p: Page, testid: string, texto: string) {
  await tid(p, testid).click()
  const alvo = norm(texto)
  const opcoes = p.getByRole('option')
  await opcoes.first().waitFor({ timeout: 5000 })
  const n = await opcoes.count()
  for (let i = 0; i < n; i++) {
    const o = opcoes.nth(i)
    if (norm(await o.innerText()) === alvo) { await o.click(); return }
  }
  await p.keyboard.press('Escape')
  throw new Falha(`Opção "${texto}" não existe em ${testid}`)
}

async function digitarValor(p: Page, testid: string, c: number) {
  const el = tid(p, testid)
  await el.click()
  await p.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A')
  await p.keyboard.press('Backspace')
  await el.pressSequentially(String(c), { delay: 30 }) // máscara de moeda: dígitos em centavos
  const v = cents(await el.inputValue())
  if (v !== c) throw new Falha(`Valor em ${testid} ficou ${brl(v)} em vez de ${brl(c)}`)
}

async function escolherNaBusca(p: Page, testid: string, termo: string, contem: string) {
  await tid(p, testid).fill(termo)
  const itens = p.locator('.tf-glass-popover li button')
  await itens.first().waitFor({ timeout: 8000 }).catch(() => { throw new Falha(`Nada encontrado no Tenfront para "${termo}"`) })
  const n = await itens.count()
  for (let i = 0; i < n; i++) {
    const t = await itens.nth(i).innerText()
    if (norm(t).includes(norm(contem))) { await itens.nth(i).click(); return t }
  }
  throw new Falha(`"${contem}" não apareceu na busca por "${termo}"`)
}

async function dadosGerais(p: Page, d: Payload) {
  const loja = LOJA_TENFRONT[d.loja_codigo]
  const cab = await p.locator('header, body').first().innerText()
  if (!loja || !norm(cab).includes(norm(loja))) throw new Falha(`Loja ativa no Tenfront não é ${loja ?? d.loja_codigo}. Troque a loja no menu do usuário.`)

  await tid(p, 'dg-cliente-busca').fill(d.cliente.documento)
  await tid(p, 'dg-buscar-documento').click()
  const res = p.locator('.tf-glass-popover li button')
  try { await res.first().waitFor({ timeout: 8000 }) } catch { /* pode selecionar direto */ }
  if (await res.count()) {
    const n = await res.count(); let ok = false
    for (let i = 0; i < n; i++) {
      if ((await res.nth(i).innerText()).replace(/\D/g, '').includes(d.cliente.documento)) { await res.nth(i).click(); ok = true; break }
    }
    if (!ok) throw new Falha(`Cliente ${d.cliente.documento} não está cadastrado no Tenfront`)
  }
  await p.waitForTimeout(800)
  if (!(await tid(p, 'dg-nome').inputValue())) throw new Falha(`Cliente ${d.cliente.documento} não está cadastrado no Tenfront`)

  await escolher(p, 'dg-vendedor-select', d.vendedor)
  if (d.trocas.length) await escolher(p, 'dg-intencao-select', 'Dar aparelho e comprar um outro (Upgrade)')
  await tid(p, 'dg-proximo').click()
}

async function trocas(p: Page, d: Payload) {
  for (const t of d.trocas) {
    await escolherNaBusca(p, 'tc-produto-busca', t.produto, t.produto)
    await escolher(p, 'tc-categoria', t.categoria ?? 'Seminovo')
    if (t.cor) await escolher(p, 'tc-cor', t.cor)
    else { // primeira cor do produto
      await tid(p, 'tc-cor').click()
      const o = p.getByRole('option').filter({ hasNotText: '—' }).first()
      await o.waitFor({ timeout: 5000 }); await o.click()
    }
    await escolher(p, 'tc-estoque', t.estoque ?? 'Loja')
    if (t.imei) await tid(p, 'tc-imei').fill(t.imei)
    if (t.avarias?.length) {
      await tid(p, 'tc-avarias-trigger').click()
      for (const a of t.avarias) {
        const op = tid(p, 'tc-avaria-option').filter({ hasText: a })
        if (!(await op.count())) throw new Falha(`Avaria "${a}" não existe no Tenfront`)
        await op.first().click()
      }
      await p.keyboard.press('Escape')
    }
    await digitarValor(p, 'tc-proposta', t.proposta_cents)
    await tid(p, 'tc-adicionar').click()
    await p.waitForTimeout(800)
  }
  await tid(p, 'tc-proximo').click()
}

async function venda(p: Page, d: Payload) {
  for (const it of d.itens) {
    if (it.imei) {
      await escolher(p, 'vd-consultar-codigo', 'Sim')
      await escolher(p, 'vd-identificacao', 'IMEI')
      await tid(p, 'vd-imei-busca').fill(it.imei)
      await p.waitForTimeout(1500)
    } else {
      await escolher(p, 'vd-consultar-codigo', 'Não')
      await escolherNaBusca(p, 'vd-produto-busca', it.sku ?? it.nome, it.sku ?? it.nome)
      await p.waitForTimeout(800)
    }
    const varejo = cents(await tid(p, 'vd-valor-varejo').inputValue())
    if (!varejo) throw new Falha(`${it.nome}: produto não carregou no Tenfront (${it.imei ?? it.sku})`)
    if (varejo !== it.valor_cents) throw new Falha(`${it.nome}: preço no Tenfront é ${brl(varejo)}, no pedido ${brl(it.valor_cents)}`)
    if (it.desconto_cents) await digitarValor(p, 'vd-desconto-valor', it.desconto_cents)
    await tid(p, 'vd-adicionar').click()
    await p.waitForTimeout(800)
  }
  await tid(p, 'vd-proximo').click()
  await tid(p, 'bd-proximo').click() // brinde: nenhum
}

async function pagamento(p: Page, d: Payload) {
  for (const pg of d.pagamentos) {
    await escolher(p, 'pg-forma-pagamento', pg.forma)
    if (pg.forma === 'Cartão') {
      if (!pg.maquina || !pg.bandeira || !pg.parcelas) throw new Falha('Pagamento em cartão sem máquina, bandeira ou parcelas')
      await escolher(p, 'tender-maquina-select', pg.maquina)
      await escolher(p, 'tender-bandeira-select', pg.bandeira)
      await escolher(p, 'tender-parcelas', pg.parcelas)
    }
    await digitarValor(p, 'tender-valor', pg.valor_cents)
    await tid(p, 'pg-adicionar-pagamento').click()
    await p.waitForTimeout(800)
  }
  const saldo = await tid(p, 'saldo-chip').innerText()
  if (cents(saldo) !== 0) throw new Falha(`Saldo não fechou no Tenfront: ${saldo.trim()}`)
}

export function tenfrontVenda(gateway: Gateway): Executor {
  return {
    writes: MODO === 'gerar',
    async run(job): Promise<JobResult> {
      const d = job.payload as Payload
      const c = await browser()
      const p: Page = await c.newPage()
      p.on('dialog', (dl: any) => dl.accept())
      try {
        await p.goto(URL_NOVO, { waitUntil: 'domcontentloaded' })
        if (/login|entrar/i.test(p.url())) throw new Falha('Tenfront pediu login. Entre na janela do robô e aprove a venda de novo.')
        await tid(p, 'dg-cliente-busca').waitFor({ timeout: 20000 })
        await dadosGerais(p, d)
        if (d.trocas.length) await trocas(p, d)
        await venda(p, d)
        await pagamento(p, d)
      } catch (e) {
        // Nada foi gravado: o Tenfront só grava no Gerar nota.
        const msg = e instanceof Falha ? e.message : `Erro ao preencher: ${String(e).slice(0, 200)}`
        await p.screenshot({ path: `/tmp/fc-${job.id}.png` }).catch(() => {})
        await p.close().catch(() => {})
        return { outcome: 'falha', summary: msg }
      }

      if (MODO === 'parar') {
        await p.bringToFront()
        return { outcome: 'sucesso', summary: 'Atendimento preenchido no Tenfront. Confira a tela do robô e clique em Gerar nota.' }
      }
      // Modo gerar: um clique, sem repetição.
      await tid(p, 'finalizar').click()
      await p.waitForTimeout(5000)
      return { outcome: 'sucesso', summary: 'Gerar nota clicado; conferindo pela API.' }
    },
    async verify(job): Promise<JobResult> {
      const r = await gateway('verificar_venda', { job_id: job.id })
      if (r.encontrados?.length === 1) return { outcome: 'verificado', summary: `Venda no Tenfront: atendimento ${r.encontrados[0].sequencia}`, external_ref: String(r.encontrados[0].sequencia) }
      if (r.encontrados?.length > 1) return { outcome: 'incerto', summary: `Mais de um atendimento parecido (${r.encontrados.map((x: any) => x.sequencia).join(', ')}). Confira.` }
      return { outcome: 'aguardando', summary: MODO === 'parar' ? 'Aguardando alguém clicar em Gerar nota no robô.' : 'Ainda não apareceu na API do Tenfront.' }
    },
  }
}
