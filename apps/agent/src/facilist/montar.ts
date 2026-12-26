// Transforma o arquivo do coletor no formato que o banco grava. Sem rede e sem navegador.
type Preco = { id: string; fornecedor_id: string; valor: number; ativo?: boolean; atualizado_em?: string | null; confirmado_em?: string | null; origem?: string | null; observacao?: string | null; esgotado?: boolean }
export type Arquivo = {
  formato: 'facilist-1'; lida_em: string; categorias_lidas: string[]
  categorias: { id: string; nome: string; categoria_pai_id: string | null }[]
  paginas: {
    total?: number
    fornecedores: { id: string; nome: string | null; local: string | null }[]
    produtos: { id: string; nome: string; categoria_id: string; subcategoria_id: string | null; precos: Preco[] }[]
  }[]
}
export type Leitura = {
  lida_em: string
  fornecedores: { id: string; nome: string; local: string | null }[]
  produtos: { id: string; nome: string; categoria: string | null; subcategoria: string | null }[]
  ofertas: { produto_id: string; fornecedor_id: string; valor_cents: number; cotado_em: string; origem: string | null; observacao: string | null; esgotado: boolean }[]
}

const VALIDADE_MS = 6 * 3600_000

export function montar(a: Arquivo, agora = Date.now()): Leitura {
  if (a?.formato !== 'facilist-1' || !Array.isArray(a.paginas)) throw new Error('O arquivo não é uma leitura do Facilist.')
  const idade = agora - Date.parse(a.lida_em)
  if (!(idade >= -60_000 && idade <= VALIDADE_MS)) throw new Error('A leitura tem mais de 6 horas. Leia o Facilist de novo.')

  const nomeCat = new Map(a.categorias.map((c) => [c.id, c.nome]))
  const forn = new Map<string, Leitura['fornecedores'][number]>()
  for (const f of a.paginas.flatMap((p) => p.fornecedores)) {
    const antes = forn.get(f.id)
    forn.set(f.id, { id: f.id, nome: f.nome || antes?.nome || '', local: f.local ?? antes?.local ?? null })
  }
  const produtos = new Map<string, Leitura['produtos'][number]>()
  const ofertas = new Map<string, Leitura['ofertas'][number]>()
  for (const p of a.paginas.flatMap((x) => x.produtos)) {
    for (const o of p.precos) {
      const valor_cents = Math.round(Number(o.valor) * 100)
      const f = forn.get(o.fornecedor_id)
      const datas = [o.atualizado_em, o.confirmado_em].map((d) => Date.parse(d ?? '')).filter((d) => !Number.isNaN(d))
      if (!(valor_cents > 0) || o.ativo === false || !f || !datas.length) continue
      f.nome ||= 'Fornecedor sem nome'
      produtos.set(p.id, { id: p.id, nome: p.nome.trim(), categoria: nomeCat.get(p.categoria_id) ?? null, subcategoria: nomeCat.get(p.subcategoria_id ?? '') ?? null })
      ofertas.set(o.id, {
        produto_id: p.id, fornecedor_id: f.id, valor_cents, cotado_em: new Date(Math.max(...datas)).toISOString(),
        origem: o.origem ?? null, observacao: o.observacao ?? null, esgotado: o.esgotado === true,
      })
    }
  }
  if (!ofertas.size) throw new Error('A leitura não tem nenhum preço.')
  const usados = new Set([...ofertas.values()].map((o) => o.fornecedor_id))
  return { lida_em: a.lida_em, fornecedores: [...forn.values()].filter((f) => usados.has(f.id)), produtos: [...produtos.values()], ofertas: [...ofertas.values()] }
}
