// Edge Function: lê a foto da nota fiscal de compra (DANFE) com o Claude e devolve
// fornecedor, número, chave de acesso e itens. Não grava nada.
// A chave fica no segredo ANTHROPIC_API_KEY da função; nunca vai para o app.
// Corpo: { imagens: [{ data: <base64 sem prefixo>, media_type }] } (1 a 4 fotos da mesma nota)
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { cors, json } from '../_shared/cors.ts'

const SCHEMA = {
  type: 'object',
  properties: {
    fornecedor_nome: { type: ['string', 'null'], description: 'Razão social do emitente' },
    fornecedor_documento: { type: ['string', 'null'], description: 'CNPJ ou CPF do emitente, só dígitos' },
    numero: { type: ['string', 'null'], description: 'Número da NF-e' },
    serie: { type: ['string', 'null'] },
    chave: { type: ['string', 'null'], description: 'Chave de acesso de 44 dígitos, só dígitos, ou null se não estiver legível por inteiro' },
    emissao: { type: ['string', 'null'], description: 'Data de emissão no formato AAAA-MM-DD' },
    valor_total: { type: ['number', 'null'], description: 'Valor total da nota em reais' },
    itens: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          codigo: { type: ['string', 'null'], description: 'Código do produto do fornecedor' },
          descricao: { type: 'string' },
          ncm: { type: ['string', 'null'] },
          quantidade: { type: 'number' },
          valor_unitario: { type: 'number', description: 'Valor unitário em reais' },
        },
        required: ['codigo', 'descricao', 'ncm', 'quantidade', 'valor_unitario'],
        additionalProperties: false,
      },
    },
  },
  required: ['fornecedor_nome', 'fornecedor_documento', 'numero', 'serie', 'chave', 'emissao', 'valor_total', 'itens'],
  additionalProperties: false,
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
  const { data: me } = await user.auth.getUser()
  if (!me?.user) return json({ ok: false, message: 'Faça login.' }, 401)
  const { data: pode } = await user.rpc('tem_permissao', { p_code: 'compras.gerir' })
  if (!pode) return json({ ok: false, message: 'Sem permissão para dar entrada em produtos.' }, 403)
  if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ ok: false, code: 'sem_chave', message: 'A leitura por IA ainda não foi ativada: falta a chave ANTHROPIC_API_KEY nos segredos das funções.' })

  const body = await req.json().catch(() => ({}))
  const imgs = (Array.isArray(body?.imagens) ? body.imagens : []).slice(0, 4)
    .map((i: { data?: string; media_type?: string }) => ({ data: String(i?.data ?? ''), media_type: ['image/jpeg', 'image/png', 'image/webp'].includes(String(i?.media_type)) ? i.media_type! : 'image/jpeg' }))
    .filter((i: { data: string }) => i.data.length > 1000 && i.data.length < 7_000_000)
  if (!imgs.length) return json({ ok: false, message: 'Envie a foto da nota.' })

  const client = new Anthropic()
  try {
    const r = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          ...imgs.map((i: { data: string; media_type: string }) => ({ type: 'image', source: { type: 'base64', media_type: i.media_type, data: i.data } })),
          { type: 'text', text: 'Estas fotos são de uma nota fiscal de compra (DANFE) de uma loja de celulares. Transcreva emitente, CNPJ, número, série, chave de acesso, data de emissão, valor total e a tabela de produtos (código, descrição, NCM, quantidade, valor unitário). Copie exatamente o que está impresso. Não invente nem complete dígitos ilegíveis: use null quando não der para ler por inteiro.' },
        ],
      }],
    // deno-lint-ignore no-explicit-any
    } as any)
    if (r.stop_reason === 'refusal') return json({ ok: false, message: 'Não consegui ler esta foto. Tente outra.' })
    // deno-lint-ignore no-explicit-any
    const e = JSON.parse((r.content as any[]).filter((c) => c.type === 'text').map((c) => c.text).join(''))
    const dig = (s: unknown) => (s == null ? null : String(s).replace(/\D/g, '') || null)
    const chave = dig(e.chave)
    return json({ ok: true, nota: {
      fornecedor: { nome: e.fornecedor_nome ?? '', documento: dig(e.fornecedor_documento) ?? '' },
      numero: e.numero ?? '', serie: e.serie ?? '', emissao: e.emissao ?? '',
      chave: chave && chave.length === 44 ? chave : '',
      valor_total_cents: e.valor_total == null ? null : Math.round(Number(e.valor_total) * 100),
      itens: (e.itens ?? []).map((i: { codigo: string | null; descricao: string; ncm: string | null; quantidade: number; valor_unitario: number }) => ({
        codigo: i.codigo, descricao: i.descricao, ncm: i.ncm, quantidade: Math.max(1, Math.round(Number(i.quantidade) || 1)), custo_cents: Math.round(Number(i.valor_unitario || 0) * 100),
      })),
    } })
  } catch (err) {
    console.error(err)
    return json({ ok: false, message: 'Não consegui ler a nota agora. Tente de novo.' })
  }
})
