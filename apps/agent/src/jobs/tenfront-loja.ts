// Loja ativa no Tenfront: conferir e trocar antes de cada lançamento.
//
// A loja que vale para gravar é a do token da sessão (claim `empresa_id`), não só a que
// aparece na tela. As duas podem divergir: a loja ativa é trocada por usuário, e o token
// se renova sozinho. Por isso conferimos as duas, antes de preencher e antes de gravar.
// Só lê o `empresa_id` do token; o token em si nunca sai da página nem vai para o log.
// deno-lint-ignore no-explicit-any
type Page = any

export class LojaErro extends Error {}

// Nome da loja como aparece no menu "Trocar de empresa" do Tenfront.
export const LOJA_TENFRONT: Record<string, string> = {
  jeq: 'FLASHOP JEQUIÉ-BA',
  alv: 'FLASHOP ALVES PEREIRA',
  ipi: 'FLASHOP IPIAÚ-BA',
}
const URL_INICIO = 'https://app.tenfront.com/inicio'

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

export type LojaAtiva = { tokenId: string | null; telaId: string | null; telaNome: string | null }

export function nomeDaLoja(codigo: string): string {
  const nome = LOJA_TENFRONT[codigo]
  if (!nome) throw new LojaErro(`Loja "${codigo}" não está configurada no robô`)
  return nome
}

/** true só quando a tela e o token apontam para a mesma loja, e ela é a esperada. */
export function lojaConfere(a: LojaAtiva, nome: string): boolean {
  return !!a.tokenId && a.tokenId === a.telaId && !!a.telaNome && norm(a.telaNome) === norm(nome)
}

export function lerLojaAtiva(p: Page): Promise<LojaAtiva> {
  return p.evaluate(() => {
    const ler = (k: string | undefined) => { try { return JSON.parse(localStorage.getItem(k ?? '') ?? 'null') } catch { return null } }
    const tela = ler('tenfront:useEmpresaStore:v1')?.state
    const sessao = ler(Object.keys(localStorage).find((k) => /^sb-.+-auth-token$/.test(k)))
    let tokenId: string | null = null
    try {
      const parte = String(sessao.access_token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
      tokenId = JSON.parse(atob(parte)).empresa_id ?? null
    } catch { /* sem sessão */ }
    return { tokenId, telaId: tela?.activeEmpresaId ?? null, telaNome: tela?.activeEmpresaNome ?? null }
  })
}

async function esperarLoja(p: Page, nome: string, ms: number): Promise<boolean> {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (lojaConfere(await lerLojaAtiva(p), nome)) return true
    await p.waitForTimeout(300)
  }
  return false
}

/** Deixa a loja certa ativa. Lança LojaErro se não conseguir; nada é gravado aqui. */
export async function garantirLoja(p: Page, codigo: string): Promise<void> {
  const nome = nomeDaLoja(codigo)
  await p.goto(URL_INICIO, { waitUntil: 'domcontentloaded' })
  const menu = p.getByLabel('Menu do usuário')
  try { await menu.waitFor({ timeout: 20000 }) } catch {
    throw new LojaErro('Tenfront pediu login. Entre na janela do robô e aprove a venda de novo.')
  }
  if (await esperarLoja(p, nome, 3000)) return

  await menu.click()
  await p.locator('[data-testid="empresa-switcher"]').click()
  const itens = p.locator('[data-testid^="empresa-switcher-item-"]')
  await itens.first().waitFor({ timeout: 8000 }).catch(() => { throw new LojaErro('O Tenfront não mostrou a lista de lojas') })
  const n = await itens.count()
  let clicou = false
  for (let i = 0; i < n; i++) {
    if (norm(await itens.nth(i).innerText()) === norm(nome)) { await itens.nth(i).click(); clicou = true; break }
  }
  if (!clicou) throw new LojaErro(`O usuário do robô não tem acesso à loja ${nome} no Tenfront`)
  if (!(await esperarLoja(p, nome, 20000))) throw new LojaErro(`O Tenfront não confirmou a troca para ${nome}`)
}

/** Última conferência, para chamar logo antes de gravar. */
export async function conferirLoja(p: Page, codigo: string): Promise<void> {
  const nome = nomeDaLoja(codigo)
  const a = await lerLojaAtiva(p)
  if (!lojaConfere(a, nome)) throw new LojaErro(`A loja ativa no Tenfront mudou durante o lançamento (está ${a.telaNome ?? 'desconhecida'}, deveria ser ${nome}). Nada foi gravado.`)
}
