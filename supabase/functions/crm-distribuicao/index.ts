// Ponte de leitura para o RAIO CRM (github.com/MarcosPedroza31/raio-crm).
// Entrega ao CRM os produtos que os fornecedores têm hoje, para venda sob encomenda.
// Nunca devolve custo, fornecedor, local nem observação.
//
// Segredo no Vault, lido por crm_config(): crm_token (longo e aleatório, o mesmo do RAIO).
// Publicar com verify_jwt desligado: quem protege é o token.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const same = async (a: string, b: string) => {
  const h = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const [x, y] = await Promise.all([h(a), h(b)])
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: cfg, error: cfgError } = await db.rpc('crm_config')
  if (cfgError) return new Response('erro', { status: 500 })
  const token = cfg?.crm_token
  if (!token || token.length < 32 || !(await same(req.headers.get('x-crm-token') ?? '', token))) return new Response('não autorizado', { status: 401 })

  const { data: run, error } = await db.from('sync_runs').select('id, finished_at').eq('integration_key', 'facilist').eq('status', 'concluida')
    .order('id', { ascending: false }).limit(1).maybeSingle()
  if (error) return new Response('erro', { status: 500 })
  if (!run) return Response.json({ atualizado_em: null, produtos: [] })

  const offers: { product_id: string; quoted_at: string }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('distribution_offers').select('product_id, quoted_at').eq('sync_run_id', run.id).eq('sold_out', false).order('id').range(from, from + 999)
    if (error) return new Response('erro', { status: 500 })
    offers.push(...data)
    if (data.length < 1000) break
  }
  // Mesma regra do app: cotação 48 h mais velha que a mais nova da leitura não vale.
  const newest = Math.max(...offers.map((o) => Date.parse(o.quoted_at)))
  const available = new Set(offers.filter((o) => Date.parse(o.quoted_at) >= newest - 48 * 3600_000).map((o) => o.product_id))

  const products: { external_id: string; name: string; category: string | null; subcategory: string | null }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('distribution_products').select('external_id, name, category, subcategory').order('external_id').range(from, from + 999)
    if (error) return new Response('erro', { status: 500 })
    products.push(...data)
    if (data.length < 1000) break
  }
  return Response.json({
    atualizado_em: run.finished_at,
    produtos: products.filter((p) => available.has(p.external_id)).map((p) => ({
      id: p.external_id, nome: p.name, categoria: [p.category, p.subcategory].filter(Boolean).join(' / ') || null,
      // Quando o app tiver o preço de venda, leia a coluna aqui. Nunca coloque price_cents: é o custo.
      preco_venda_cents: null,
    })),
  })
})
