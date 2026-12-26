// Leitura do Facilist no Chrome do dono, já logado. O Claude cola este arquivo na aba
// https://facilist.com.br/app/catalogo (Claude no Chrome) e chama fcFacilist.ler().
// Só leitura: abre cada categoria pelos links da própria página e guarda as respostas
// que a tela recebe. Não chama o servidor do Facilist por conta própria, não busca e
// não abre conversa com fornecedor. Telefone e WhatsApp não são guardados.
// No fim, baixa um arquivo facilist-<data>.json, que `npm run importar-facilist` envia.
globalThis.fcFacilist ??= (() => {
  const paginas = new Map() // categoria -> (offset -> resposta)
  const categorias = new Map()
  const estado = { fase: 'parado', categoria: null, erro: null, resumo: null }
  const espera = (ms) => new Promise((r) => setTimeout(r, ms))

  const original = globalThis.fetch
  globalThis.fetch = async function (...a) {
    const r = await original.apply(this, a)
    try {
      const url = new URL(a[0]?.url ?? a[0], location.href)
      if (r.ok && url.pathname.endsWith('/rpc/catalogo_publico')) {
        const q = JSON.parse(a[1]?.body ?? 'null') ?? {}
        if (q.p_categoria_id && !q.p_subcategoria_id && !q.p_busca && !q.p_precos_limit) {
          const m = paginas.get(q.p_categoria_id) ?? new Map()
          paginas.set(q.p_categoria_id, m) // antes do await: as páginas chegam juntas
          r.clone().json().then((j) => m.set(q.p_offset ?? 0, j)).catch(() => {})
        }
      }
    } catch { /* outra chamada da página: não interessa */ }
    return r
  }

  const links = (param) => [...document.querySelectorAll(`a[href*="${param}="]`)].map((a) => {
    const u = new URL(a.href)
    return { a, id: u.searchParams.get(param), pai: u.searchParams.get('cat'), nome: a.innerText.split('\n')[0].trim(), sub: u.searchParams.has('sub') }
  })
  const raizes = () => links('cat').filter((l) => !l.sub && /preços? atualizados?/i.test(l.a.innerText))
  const completa = (id) => {
    const m = paginas.get(id)
    const total = m?.get(0)?.total
    return total !== undefined && [...m.values()].reduce((n, x) => n + (x.produtos?.length ?? 0), 0) >= total
  }
  async function ate(pronto, ms, erro) {
    const fim = Date.now() + ms
    while (!pronto()) { if (Date.now() > fim) throw new Error(erro); await espera(100) }
  }

  // Só os campos que o app usa.
  const enxuto = (j) => ({
    total: j.total,
    fornecedores: (j.fornecedores ?? []).map(({ id, nome, local }) => ({ id, nome, local })),
    produtos: (j.produtos ?? []).map((p) => ({
      id: p.id, nome: p.nome, categoria_id: p.categoria_id, subcategoria_id: p.subcategoria_id,
      precos: (p.precos ?? []).map(({ id, fornecedor_id, valor, ativo, atualizado_em, confirmado_em, origem, observacao, esgotado }) =>
        ({ id, fornecedor_id, valor, ativo, atualizado_em, confirmado_em, origem, observacao, esgotado })),
    })),
  })

  async function ler(limiteMs = 30_000) {
    paginas.clear(); categorias.clear()
    Object.assign(estado, { fase: 'lendo', categoria: null, erro: null, resumo: null })
    try {
      await ate(() => raizes().length > 0, 15_000, 'O catálogo não abriu. Confira se o Facilist está logado.')
      const lista = raizes().map(({ id, nome }) => ({ id, nome }))
      for (const c of lista) {
        estado.categoria = c.nome
        categorias.set(c.id, { id: c.id, nome: c.nome, categoria_pai_id: null })
        await ate(() => raizes().some((l) => l.id === c.id), 10_000, `A categoria ${c.nome} sumiu da página.`)
        raizes().find((l) => l.id === c.id).a.click()
        await ate(() => completa(c.id), limiteMs, `A categoria ${c.nome} não carregou inteira.`)
        // Categoria com mais de uma subcategoria mostra os cartões delas.
        for (const s of links('sub')) if (s.pai === c.id && s.nome) categorias.set(s.id, { id: s.id, nome: s.nome, categoria_pai_id: c.id })
        history.back()
      }
      const saida = {
        formato: 'facilist-1', lida_em: new Date().toISOString(), categorias_lidas: lista.map((c) => c.id),
        categorias: [...categorias.values()], paginas: lista.flatMap((c) => [...paginas.get(c.id).values()].map(enxuto)),
      }
      const produtos = saida.paginas.flatMap((p) => p.produtos)
      estado.resumo = { categorias: lista.length, produtos: produtos.length, precos: produtos.reduce((n, p) => n + p.precos.length, 0) }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(saida)], { type: 'application/json' }))
      a.download = `facilist-${saida.lida_em.replace(/[:.]/g, '-')}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
      estado.arquivo = a.download
      estado.fase = 'pronto'
    } catch (e) {
      Object.assign(estado, { fase: 'falhou', erro: e.message })
    }
    return { ...estado }
  }
  return { ler, estado }
})()
