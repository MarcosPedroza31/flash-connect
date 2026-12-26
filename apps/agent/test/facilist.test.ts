// Leitura do Facilist de ponta a ponta com um site e um gateway simulados. Usa o Chrome instalado, invisível.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { montar, type Arquivo } from '../src/facilist/montar.ts'

const raiz = fileURLToPath(new URL('..', import.meta.url))
const coletor = readFileSync(join(raiz, 'src/facilist/coletor.js'), 'utf8')
const pasta = mkdtempSync(join(tmpdir(), 'facilist-'))

// Imita o catálogo: categorias em cartões, subcategorias pré-carregadas e páginas de 120.
const site = `<main></main><script>
const J=b=>fetch('/rest/v1/rpc/catalogo_publico',{method:'POST',body:JSON.stringify(b)}).then(r=>r.json())
const cache=new Set(), main=document.querySelector('main')
const card=(h,t)=>'<a href="'+h+'">'+t+'</a>'
async function tela(){const cat=new URL(location).searchParams.get('cat')
 if(!cat){main.innerHTML=card('?cat=c1','IPHONE<br>300 preços atualizados')+card('?cat=c2','GAMES<br>1 preço atualizado');return}
 main.innerHTML=card('?','Catálogo')+(cat==='c1'?card('?cat=c1&sub=s1','NOVO<br>1 preço atualizado')+card('?cat=c1&sub=s2','VITRINE<br>1 preço atualizado'):'')
 if(cache.has(cat))return; cache.add(cat)
 if(cat==='c1')J({p_categoria_id:cat,p_subcategoria_id:'s1',p_offset:0})
 const {total}=await J({p_categoria_id:cat,p_offset:0}); for(let o=120;o<total;o+=120)J({p_categoria_id:cat,p_offset:o})}
addEventListener('click',e=>{const a=e.target.closest('a[href^="?"]');if(a){e.preventDefault();history.pushState({},'',a.href);tela()}})
addEventListener('popstate',tela); tela()</script>`

let falta = false
let gateway: { status: number; corpo: unknown; recebido: any } = { status: 200, corpo: { ok: true, ofertas: 1, produtos: 1 }, recebido: null }
const servidor = http.createServer((q, r) => {
  let b = ''
  q.on('data', (c) => { b += c })
  q.on('end', () => {
    const js = (x: unknown, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)) }
    if (q.url === '/gateway') { gateway.recebido = { token: q.headers['x-agent-token'], ...JSON.parse(b) }; return js(gateway.corpo, gateway.status) }
    if (!q.url!.includes('catalogo_publico')) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return r.end(site) }
    const d = JSON.parse(b)
    const total = d.p_categoria_id === 'c1' ? 300 : 1
    if (falta && d.p_offset === 120) return js({ erro: 'x' }, 500)
    const agora = new Date().toISOString()
    js({ total, fornecedores: [{ id: 'f1', nome: 'UM', local: 'A', whatsapp: '5500', telefone: '5500' }], produtos: Array.from({ length: Math.min(120, total - d.p_offset) }, (_, i) => {
      const k = `${d.p_categoria_id}-${d.p_offset + i}`
      return { id: k, nome: ` P${k} `, categoria_id: d.p_categoria_id, subcategoria_id: 's1', divisor: i % 2 === 0, precos: [
        { id: `o${k}`, fornecedor_id: 'f1', valor: 10.1 + i, ativo: true, atualizado_em: '2026-01-01T00:00:00Z', confirmado_em: agora, esgotado: false },
        { id: `x${k}`, fornecedor_id: 'f1', valor: 5, ativo: false, atualizado_em: agora }] }
    }) })
  })
})
let base = ''
let nav: Awaited<ReturnType<typeof chromium.launch>>
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`
  nav = await chromium.launch({ channel: 'chrome', headless: true })
})
after(async () => { await nav?.close(); servidor.close() })

async function ler(limiteMs = 30_000) {
  const p = await nav.newPage()
  await p.goto(`${base}/app/catalogo`)
  await p.evaluate(coletor)
  const baixa = p.waitForEvent('download', { timeout: 40_000 }).catch(() => null)
  const estado: any = await p.evaluate(`fcFacilist.ler(${limiteMs})`)
  if (estado.fase !== 'pronto') { await p.close(); return { estado, arquivo: '' } }
  const arquivo = join(pasta, `${Date.now()}.json`)
  await (await baixa)!.saveAs(arquivo)
  await p.close()
  return { estado, arquivo }
}
const importar = (...a: string[]) => new Promise<{ codigo: number | null; saida: string }>((ok) => {
  const f = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', join(raiz, 'src/importar-facilist.ts'), ...a], { env: { ...process.env, FC_GATEWAY_URL: `${base}/gateway`, FC_AGENT_TOKEN: 'token-de-teste' } })
  let saida = ''
  f.stdout.on('data', (d) => { saida += d }); f.stderr.on('data', (d) => { saida += d })
  f.on('close', (codigo) => ok({ codigo, saida }))
})

test('lê todas as categorias, confere sem enviar, envia e apaga o arquivo', async () => {
  const { estado, arquivo } = await ler()
  assert.deepEqual(estado.resumo, { categorias: 2, produtos: 301, precos: 602 })
  const texto = readFileSync(arquivo, 'utf8')
  assert.ok(!/whatsapp|telefone|5500/.test(texto))
  const l = montar(JSON.parse(texto))
  assert.equal(l.ofertas.length, 301) // inativos fora; `divisor` dentro
  assert.equal(l.ofertas[0].valor_cents, 1010)
  assert.ok(Date.now() - Date.parse(l.ofertas[0].cotado_em) < 60_000)
  assert.deepEqual(l.produtos[0], { id: 'c1-0', nome: 'Pc1-0', categoria: 'IPHONE', subcategoria: 'NOVO' })

  const so = await importar(arquivo)
  assert.equal(so.codigo, 0); assert.match(so.saida, /301 preços.*nada foi enviado/s); assert.equal(gateway.recebido, null)

  gateway.status = 400; gateway.corpo = { error: 'gravar_distribuicao' }
  const recusado = await importar(arquivo, '--enviar')
  assert.equal(recusado.codigo, 1); assert.match(recusado.saida, /Nada foi gravado/); assert.ok(existsSync(arquivo))

  gateway.status = 200; gateway.corpo = { ok: true, ofertas: 301, produtos: 301 }
  const ok = await importar(arquivo, '--enviar')
  assert.equal(ok.codigo, 0, ok.saida); assert.match(ok.saida, /Gravado no app: 301/); assert.ok(!existsSync(arquivo))
  assert.equal(gateway.recebido.action, 'gravar_distribuicao'); assert.equal(gateway.recebido.token, 'token-de-teste')
  assert.deepEqual(gateway.recebido.leitura, l)
  assert.ok(!/UM|token-de-teste/.test(so.saida + recusado.saida + ok.saida))
})

test('categoria incompleta não baixa nada', async () => {
  falta = true
  const { estado } = await ler(2_000)
  assert.equal(estado.fase, 'falhou'); assert.match(estado.erro, /IPHONE não carregou inteira/)
})

test('recusa arquivo velho, vazio ou de outro formato', async () => {
  const a: Arquivo = { formato: 'facilist-1', lida_em: new Date().toISOString(), categorias_lidas: [], categorias: [], paginas: [] }
  assert.throws(() => montar(a), /nenhum preço/)
  assert.throws(() => montar({ ...a, lida_em: new Date(Date.now() - 7 * 3600_000).toISOString() }), /6 horas/)
  const f = join(pasta, 'outro.json'); writeFileSync(f, '{}')
  assert.equal((await importar(f, '--enviar')).codigo, 1)
})
