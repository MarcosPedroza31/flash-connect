// Envia ao Flash Connect uma leitura do Facilist baixada pelo coletor.
//   npm run importar-facilist -- <arquivo.json>            confere e mostra o resumo; não envia nada
//   npm run importar-facilist -- <arquivo.json> --enviar   grava no app e apaga o arquivo
// Usa o mesmo token do agente, lido do Keychain. Não mostra nome de fornecedor.
import { execFileSync } from 'node:child_process'
import { readFileSync, unlinkSync } from 'node:fs'
import { montar } from './facilist/montar.ts'

const args = process.argv.slice(2)
const arquivo = args.find((a) => !a.startsWith('--'))
if (!arquivo) { console.error('Informe o arquivo da leitura.'); process.exit(1) }

try {
  const leitura = montar(JSON.parse(readFileSync(arquivo, 'utf8')))
  console.log(`Leitura de ${leitura.lida_em}: ${leitura.ofertas.length} preços, ${leitura.produtos.length} produtos, ${leitura.fornecedores.length} fornecedores.`)
  if (!args.includes('--enviar')) {
    console.log('Só conferência: nada foi enviado. Use --enviar para gravar no app.')
  } else {
    const url = process.env.FC_GATEWAY_URL
    if (!url) throw new Error('Defina FC_GATEWAY_URL.')
    const token = process.env.FC_AGENT_TOKEN // só para desenvolvimento
      ?? execFileSync('security', ['find-generic-password', '-s', 'flash-connect-agent', '-w']).toString().trim()
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-token': token },
      body: JSON.stringify({ action: 'gravar_distribuicao', leitura }),
    })
    const r = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`O app recusou a leitura (HTTP ${res.status}${r.error ? `, ${r.error}` : ''}). Nada foi gravado.`)
    unlinkSync(arquivo) // tem o nome dos fornecedores: não fica no Mac
    console.log(r.repetida ? 'Esta leitura já estava no app.' : `Gravado no app: ${r.ofertas} preços de ${r.produtos} produtos.`)
  }
} catch (e) {
  console.error((e as Error).message)
  process.exit(1)
}
