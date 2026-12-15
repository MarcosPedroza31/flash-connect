// Edge Function: lê a etiqueta do fundo da caixa do aparelho (foto) com o Claude
// e devolve IMEI(s), serial, modelo, memória e cor. Não grava nada.
// A chave fica no segredo ANTHROPIC_API_KEY da função; nunca vai para o app.
// Corpo: { imagem: <base64 sem prefixo>, media_type: 'image/jpeg' | 'image/png' | 'image/webp' }
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { cors, json } from '../_shared/cors.ts'

const SCHEMA = {
  type: 'object',
  properties: {
    imeis: { type: 'array', items: { type: 'string' }, description: 'IMEIs de 15 dígitos impressos na etiqueta (IMEI, IMEI1, IMEI2, MEID não)' },
    serial: { type: ['string', 'null'], description: 'Número de série (Serial No. / S/N), ou null' },
    modelo: { type: ['string', 'null'], description: 'Modelo comercial, ex.: iPhone 15 Pro Max' },
    memoria: { type: ['string', 'null'], description: 'Armazenamento, ex.: 256 GB' },
    cor: { type: ['string', 'null'], description: 'Cor como impressa na caixa' },
  },
  required: ['imeis', 'serial', 'modelo', 'memoria', 'cor'],
  additionalProperties: false,
}

function luhn(s: string) {
  if (!/^\d{15}$/.test(s)) return false
  let sum = 0
  for (let i = 0; i < 15; i++) { let d = Number(s[14 - i]); if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 } sum += d }
  return sum % 10 === 0
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: me } = await user.auth.getUser()
  if (!me?.user) return json({ ok: false, message: 'Faça login.' }, 401)
  const [{ data: a }, { data: b }] = await Promise.all([
    user.rpc('tem_permissao', { p_code: 'scanner.usar' }),
    user.rpc('tem_permissao', { p_code: 'vendas.registrar' }),
  ])
  if (!a && !b) return json({ ok: false, message: 'Sem permissão para usar o leitor.' }, 403)
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ ok: false, code: 'sem_chave', message: 'A leitura por IA ainda não foi ativada: falta a chave ANTHROPIC_API_KEY nos segredos das funções.' })

  const body = await req.json().catch(() => ({}))
  const imagem = String(body?.imagem ?? '')
  const media = ['image/jpeg', 'image/png', 'image/webp'].includes(body?.media_type) ? body.media_type : 'image/jpeg'
  if (imagem.length < 1000 || imagem.length > 7_000_000) return json({ ok: false, message: 'Foto inválida ou grande demais.' })

  const client = new Anthropic()
  try {
    const r = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: media, data: imagem } },
          { type: 'text', text: 'Esta é a etiqueta do fundo da caixa de um celular (ou o próprio aparelho/tela de informações). Transcreva exatamente os números impressos: todos os IMEIs de 15 dígitos e o número de série. Não invente nem complete dígitos ilegíveis: se um número não estiver legível por inteiro, deixe de fora. Informe também modelo, armazenamento e cor se estiverem escritos.' },
        ],
      }],
    // deno-lint-ignore no-explicit-any
    } as any)
    if (r.stop_reason === 'refusal') return json({ ok: false, message: 'Não consegui ler esta foto. Tente outra.' })
    // deno-lint-ignore no-explicit-any
    const txt = (r.content as any[]).filter((c) => c.type === 'text').map((c) => c.text).join('')
    const e = JSON.parse(txt)
    const todos = [...new Set((e.imeis ?? []).map((s: string) => String(s).replace(/\D/g, '')).filter((s: string) => s.length === 15))] as string[]
    return json({ ok: true, etiqueta: {
      imeis: todos.filter(luhn), imeis_invalidos: todos.filter((s) => !luhn(s)),
      serial: e.serial ? String(e.serial).replace(/\s/g, '').toUpperCase() : null,
      modelo: e.modelo ?? null, memoria: e.memoria ?? null, cor: e.cor ?? null,
    } })
  } catch (err) {
    console.error(err)
    return json({ ok: false, message: 'Não consegui ler a foto agora. Tente de novo.' })
  }
})
