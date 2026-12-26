// Executor `lancar_entrada_tenfront`: importa o XML da nota em Fiscal › Nota de entrada
// do Tenfront e preenche o IMEI de cada unidade (mapa em docs/automacao-tenfront.md).
//
// Regras:
// - Só entradas com XML (o Tenfront importa a nota por ele). Sem XML => 'falha'.
// - Preenche Dados gerais e Produtos e PARA antes do Pagamento: uma pessoa confere,
//   preenche o pagamento e confirma. O robô nunca clica no Confirmar final.
// - Qualquer divergência (loja errada, produto não achado, IMEI recusado) => 'falha' e
//   o rascunho é cancelado no próprio Tenfront ("Cancelar importação de XML").
// - A confirmação é pela leitura da API (gateway `verificar_entrada`: IMEIs no estoque da loja).
import type { Executor, Gateway, JobResult } from './index.ts'

type Unidade = { imei: string; imei2?: string | null; serial?: string | null }
type Item = { descricao: string; quantidade: number; identificado: boolean; produto_tenfront?: string | null; cor?: string | null; unidades: Unidade[] }
type Payload = { stock_entry_id: string; loja_codigo: string; xml?: string | null; nota: { chave?: string | null; numero?: string }; itens: Item[] }

const LOJA_TENFRONT: Record<string, string> = { jeq: 'FLASHOP JEQUIÉ-BA', alv: 'FLASHOP ALVES PEREIRA', ipi: 'FLASHOP IPIAÚ-BA', cd: 'DEPÓSITO' }
const URL_XML = 'https://app.tenfront.com/configuracoes/fiscal/nota-entrada?novo=true&tab=xml'
const PERFIL = process.env.FC_TENFRONT_PERFIL ?? `${process.env.HOME}/Library/Application Support/flash-connect/tenfront-chrome`
const ESTOQUE = process.env.FC_ENTRADA_ESTOQUE ?? 'Loja'

class Falha extends Error {}
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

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
  const opcoes = p.getByRole('option')
  await opcoes.first().waitFor({ timeout: 5000 })
  const n = await opcoes.count()
  for (let i = 0; i < n; i++) if (norm(await opcoes.nth(i).innerText()) === norm(texto)) { await opcoes.nth(i).click(); return }
  await p.keyboard.press('Escape')
  throw new Falha(`Opção "${texto}" não existe em ${testid}`)
}

async function cancelarRascunho(p: Page) {
  try {
    const btn = tid(p, 'impxml-prod-cancelar').or(tid(p, 'entman-dg-cancelar'))
    if (await btn.count()) {
      await btn.first().click()
      await tid(p, 'operacao-em-andamento-cancelar').click({ timeout: 5000 })
    }
  } catch { /* sem rascunho aberto */ }
}

async function linha(p: Page, i: number, it: Item, rows: { n: number }) {
  const pre = `impxml-prod-linha-${i}`
  const alvo = it.produto_tenfront?.trim()
  if (!alvo) throw new Falha(`${it.descricao}: falta o produto do Tenfront para vincular`)
  await tid(p, `${pre}-busca`).fill(alvo)
  const ops = p.locator('[role=option], .tf-glass-popover li button')
  await ops.first().waitFor({ timeout: 8000 }).catch(() => { throw new Falha(`Produto "${alvo}" não encontrado no Tenfront`) })
  const n = await ops.count(); let ok = false
  for (let k = 0; k < n; k++) {
    const t = norm(await ops.nth(k).innerText())
    if (t === norm(alvo) || t.startsWith(norm(alvo))) { await ops.nth(k).click(); ok = true; break }
  }
  if (!ok) throw new Falha(`Produto "${alvo}" não apareceu na busca do Tenfront`)
  await tid(p, `${pre}-imei`).waitFor({ timeout: 5000 })

  const qtdXml = Number((await tid(p, `${pre}-qtd-xml`).innerText()).replace(/\D/g, ''))
  if (qtdXml !== it.quantidade) throw new Falha(`${it.descricao}: XML tem ${qtdXml} unidades, a entrada tem ${it.quantidade}`)
  if (it.unidades.length !== it.quantidade) throw new Falha(`${it.descricao}: ${it.unidades.length} IMEIs para ${it.quantidade} unidades`)

  await escolher(p, `${pre}-estoque`, ESTOQUE)
  if (!it.cor) throw new Falha(`${it.descricao}: falta a cor`)
  await escolher(p, `${pre}-cor`, it.cor)
  for (const u of it.unidades) {
    await tid(p, `${pre}-imei`).fill(u.imei)
    if (u.imei2) await tid(p, `${pre}-imei2`).fill(u.imei2)
    if (u.serial && u.serial !== u.imei) await tid(p, `${pre}-numero-serie`).fill(u.serial)
    await tid(p, `${pre}-bateria`).fill('100')
    const conf = tid(p, `${pre}-confirmar`)
    if (await conf.isDisabled()) {
      const motivo = await tid(p, `${pre}-obrigatorios`).innerText().catch(() => '')
      throw new Falha(`${it.descricao}: Tenfront não aceitou o IMEI ${u.imei}. ${motivo}`)
    }
    await conf.click()
    rows.n++
    await p.waitForFunction((esperado: number) => document.querySelectorAll('[data-testid="impxml-prod-adicionado-row"]').length >= esperado, rows.n, { timeout: 5000 })
      .catch(() => { throw new Falha(`${it.descricao}: o IMEI ${u.imei} não entrou na lista do Tenfront`) })
  }
}

export function tenfrontEntrada(gateway: Gateway): Executor {
  return {
    writes: false, // o robô para antes do Confirmar final
    async run(job): Promise<JobResult> {
      const d = job.payload as Payload
      if (!d.xml) return { outcome: 'falha', summary: 'Entrada sem XML: o robô só importa pela nota em XML. Lance esta pelo Tenfront (Entrada manual).' }
      const c = await browser()
      const p: Page = await c.newPage()
      p.on('dialog', (dl: any) => dl.accept())
      try {
        await p.goto(URL_XML, { waitUntil: 'domcontentloaded' })
        if (/login|entrar/i.test(p.url())) throw new Falha('Tenfront pediu login. Entre na janela do robô e aprove a entrada de novo.')
        const loja = LOJA_TENFRONT[d.loja_codigo]
        await p.waitForTimeout(1500)
        if (!loja || !norm(await p.locator('body').innerText()).includes(norm(loja))) throw new Falha(`Loja ativa no Tenfront não é ${loja ?? d.loja_codigo}. Troque a loja no menu do usuário.`)
        if (!(await tid(p, 'impxml-sem-draft').count())) throw new Falha('Já existe uma importação de XML em andamento no Tenfront. Termine ou cancele antes.')

        await tid(p, 'impxml-upload-input').setInputFiles({ name: `${d.nota.chave || d.stock_entry_id}.xml`, mimeType: 'text/xml', buffer: Buffer.from(d.xml, 'utf8') })
        await tid(p, 'impxml-ja-entrou').waitFor({ timeout: 20000 })
        await tid(p, 'impxml-ja-entrou-nao').click()
        await tid(p, 'entman-dg-proximo').click()
        await tid(p, 'impxml-prod-linha-0').waitFor({ timeout: 15000 })

        const linhas = await p.locator('[data-testid^="impxml-prod-linha-"][data-testid$="-item-fornecedor"]').count()
        if (linhas !== d.itens.length) throw new Falha(`O XML tem ${linhas} linhas e a entrada tem ${d.itens.length} itens`)
        const rows = { n: 0 }
        for (let i = 0; i < d.itens.length; i++) {
          const it = d.itens[i]
          if (!it.identificado) throw new Falha(`${it.descricao}: item sem IMEI ainda não é suportado pelo robô`)
          await linha(p, i, it, rows)
        }
        await tid(p, 'impxml-prod-proximo').click()
      } catch (e) {
        const msg = e instanceof Falha ? e.message : `Erro ao preencher: ${String(e).slice(0, 200)}`
        await p.screenshot({ path: `/tmp/fc-${job.id}.png` }).catch(() => {})
        await cancelarRascunho(p)
        await p.close().catch(() => {})
        return { outcome: 'falha', summary: msg }
      }
      await p.bringToFront()
      return { outcome: 'sucesso', summary: 'Nota e IMEIs preenchidos no Tenfront. Confira o pagamento na tela do robô e confirme a entrada.' }
    },
    async verify(job): Promise<JobResult> {
      const r = await gateway('verificar_entrada', { job_id: job.id })
      if (r.total && r.achados === r.total) return { outcome: 'verificado', summary: `Entrada no Tenfront: ${r.achados} IMEIs no estoque da loja.`, external_ref: r.ref ?? undefined }
      if (r.achados > 0) return { outcome: 'incerto', summary: `Só ${r.achados} de ${r.total} IMEIs apareceram no estoque. Confira no Tenfront.` }
      return { outcome: 'aguardando', summary: 'Aguardando alguém confirmar a entrada na tela do robô.' }
    },
  }
}
