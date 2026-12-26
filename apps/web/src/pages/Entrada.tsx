import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileCode2, ImageUp, Plus, Send, Trash2, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { formatBRL, formatDateTime } from '@/lib/format'
import { Alert, Badge, Button, Card, CardHeader, Input, PageHeader, Skeleton } from '@/components/ui'
import { cn } from '@/lib/utils'
import { LeitorCodigo, imeiValido, type Etiqueta } from '@/components/LeitorCodigo'

// Entrada de produtos: dados da nota (XML do fornecedor ou foto lida pela IA) +
// IMEI de cada unidade (foto da caixa ou bipe pela câmera). Vai para aprovação e o
// robô lança em Fiscal › Nota de entrada no Tenfront (mapa em docs/automacao-tenfront.md).

type Store = { id: string; code: string; name: string }
type Unidade = { imei: string; imei2: string | null; serial: string | null; noEstoque?: boolean }
type Item = { key: string; codigo: string | null; descricao: string; ncm: string | null; quantidade: number; custo: string; identificado: boolean; produto_tenfront: string; cor: string; unidades: Unidade[] }
type Entrada = { id: string; created_at: string; status: string; total_cents: number; fornecedor: { nome: string }; nota: { numero?: string }; job_id: string | null; tenfront_ref: string | null }

const num = (s: string) => Math.round((Number(String(s).replace(/\./g, '').replace(',', '.')) || 0) * 100)
const brl = (c: number) => formatBRL(c / 100)
const centsStr = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const uid = () => Math.random().toString(36).slice(2)
const selectCls = 'h-11 w-full rounded-xl border border-line bg-surface px-3 text-[15px] text-ink'
// Celular, smartwatch e afins (NCM 8517) ou descrição de aparelho: pede IMEI por unidade.
const pedeImei = (descricao: string, ncm: string | null) => (ncm ?? '').startsWith('8517') || /iphone|celular|smartphone|galaxy|redmi|xiaomi|motorola|ipad|watch/i.test(descricao)

// Cores como estão no Tenfront (Fiscal › Nota de entrada, conferido em 17/12/2026).
const CORES = ['(PRODUCT) RED', 'Amarelo', 'Azul', 'Azul pacífico', 'Azul sierra', 'Branco', 'Burgundy', 'CAMUFLADA', 'Cinza-espacial', 'Cloud White', 'Coral', 'Cosmic Orange', 'Deep Blue', 'DK BRONZE', 'Dourado', 'Estelar', 'Glacier', 'Grafite', 'Jet Black', 'Lavender', 'Light Gold', 'Lilás', 'MARROM', 'Midnight', 'Mist Blue', 'Night Sky', 'Ouro rosé', 'Prata', 'Prateado', 'Preto', 'Preto brilhante', 'Preto espacial', 'Preto matte', 'Preto meia-noite', 'Rosa', 'Rose Gold', 'Roxo', 'Roxo profundo', 'Sage', 'Silver', 'Sky Blue', 'Space Gray', 'Star White', 'Starlight', 'Titânio azul', 'Titânio branco', 'Titânio deserto', 'Titânio natural', 'Titânio preto', 'Transparente', 'Ultramarino', 'Verde', 'Verde acinzentado', 'Verde meia-noite', 'Verde-alpino', 'Vermelho']
const corDaDescricao = (d: string) => CORES.find((c) => new RegExp(`\\b${c.replace(/[()]/g, '')}\\b`, 'i').test(d)) ?? ''

const STATUS: Record<string, { label: string; tone: 'neutral' | 'warning' | 'info' | 'success' | 'danger' }> = {
  aguardando_aprovacao: { label: 'Aguardando aprovação', tone: 'warning' },
  na_fila: { label: 'Na fila do robô', tone: 'info' },
  em_execucao: { label: 'Robô lançando', tone: 'info' },
  aguardando_verificacao: { label: 'Conferindo no Tenfront', tone: 'info' },
  concluida: { label: 'Lançada no Tenfront', tone: 'success' },
  falhou: { label: 'Falhou', tone: 'danger' },
  cancelada: { label: 'Cancelada', tone: 'neutral' },
  resultado_incerto: { label: 'Precisa conferir', tone: 'warning' },
}

// Lê o XML da NF-e (padrão nacional) no próprio navegador.
function lerXml(txt: string) {
  const doc = new DOMParser().parseFromString(txt, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Arquivo XML inválido.')
  const t = (el: Element | Document | null | undefined, tag: string) => el?.getElementsByTagName(tag)[0]?.textContent?.trim() ?? ''
  const inf = doc.getElementsByTagName('infNFe')[0]
  if (!inf) throw new Error('Este XML não é de uma NF-e.')
  const emit = inf.getElementsByTagName('emit')[0]
  const ide = inf.getElementsByTagName('ide')[0]
  const itens = [...inf.getElementsByTagName('det')].map((d) => {
    const p = d.getElementsByTagName('prod')[0]
    const descricao = t(p, 'xProd'); const ncm = t(p, 'NCM') || null
    const quantidade = Math.max(1, Math.round(Number(t(p, 'qCom')) || 1))
    // Alguns fornecedores mandam os IMEIs em "N. de Serie: ..." nas informações adicionais do item.
    const imeis = [...new Set(t(d, 'infAdProd').match(/\b\d{15}\b/g) ?? [])].filter(imeiValido)
    return { codigo: t(p, 'cProd') || null, descricao, ncm, quantidade, custo_cents: Math.round(Number(t(p, 'vUnCom')) * 100) || 0, imeis }
  })
  return {
    fornecedor: { nome: t(emit, 'xNome'), documento: t(emit, 'CNPJ') || t(emit, 'CPF') },
    numero: t(ide, 'nNF'), serie: t(ide, 'serie'), emissao: (t(ide, 'dhEmi') || t(ide, 'dEmi')).slice(0, 10),
    chave: (inf.getAttribute('Id') ?? '').replace(/\D/g, ''),
    valor_total_cents: Math.round(Number(t(inf.getElementsByTagName('ICMSTot')[0], 'vNF')) * 100) || null,
    itens,
  }
}

async function reduzir(file: File): Promise<{ data: string; media_type: string }> {
  const img = await createImageBitmap(file)
  const k = Math.min(1, 2000 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return { data: c.toDataURL('image/jpeg', 0.85).split(',')[1], media_type: 'image/jpeg' }
}

// Nome do produto como está no cadastro do Tenfront (o robô vincula a linha da nota a ele).
function ProdutoTenfront({ value, sugestao, onChange }: { value: string; sugestao: string; onChange: (v: string) => void }) {
  const [ops, setOps] = useState<string[]>([])
  const id = useRef(`pt-${uid()}`).current
  useEffect(() => {
    const q = value.trim()
    if (!supabase || q.length < 3) { setOps([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase!.functions.invoke('tenfront', { body: { acao: 'estoque', busca: q } })
      setOps(data?.ok ? [...new Set((data.itens as { produto: string }[]).map((a) => a.produto))].slice(0, 12) : [])
    }, 400)
    return () => clearTimeout(t)
  }, [value])
  return (
    <div>
      <Input label="Produto no Tenfront" list={id} placeholder={`Ex.: ${sugestao.split(' ').slice(1, 4).join(' ')}`} value={value} onChange={(e) => onChange(e.target.value)} hint="Digite e escolha como aparece no cadastro do Tenfront." />
      <datalist id={id}>{ops.map((o) => <option key={o} value={o} />)}</datalist>
    </div>
  )
}

export function Entrada() {
  const [stores, setStores] = useState<Store[]>([])
  const [storeId, setStoreId] = useState('')
  const [origem, setOrigem] = useState<'xml' | 'foto' | 'manual'>('manual')
  const [xml, setXml] = useState<string | null>(null)
  const [fornNome, setFornNome] = useState('')
  const [fornDoc, setFornDoc] = useState('')
  const [numero, setNumero] = useState('')
  const [serie, setSerie] = useState('')
  const [chave, setChave] = useState('')
  const [emissao, setEmissao] = useState('')
  const [totalNota, setTotalNota] = useState<number | null>(null)
  const [itens, setItens] = useState<Item[]>([])
  const [ativo, setAtivo] = useState<string | null>(null)
  const [obs, setObs] = useState('')
  const [lendoNota, setLendoNota] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null)
  const [entradas, setEntradas] = useState<(Entrada & { job_status?: string })[] | null>(null)
  const xmlInput = useRef<HTMLInputElement>(null)
  const fotoInput = useRef<HTMLInputElement>(null)
  const ignorar = useRef<string | null>(null)

  const loadEntradas = useCallback(async () => {
    if (!supabase) return
    const { data } = await supabase.from('stock_entries').select('id, created_at, status, total_cents, fornecedor, nota, job_id, tenfront_ref').order('created_at', { ascending: false }).limit(15)
    const es = (data ?? []) as Entrada[]
    const ids = es.map((e) => e.job_id).filter(Boolean) as string[]
    const { data: js } = ids.length ? await supabase.from('automation_jobs').select('id, status').in('id', ids) : { data: [] }
    const m = new Map(((js ?? []) as { id: string; status: string }[]).map((j) => [j.id, j.status]))
    setEntradas(es.map((e) => ({ ...e, job_status: e.job_id ? m.get(e.job_id) : undefined })))
  }, [])

  useEffect(() => {
    if (!supabase) return
    void (async () => {
      const { data } = await supabase!.from('stores').select('id, code, name').eq('active', true).order('name')
      const ss = (data ?? []) as Store[]
      setStores(ss)
      setStoreId((c) => c || ss.find((s) => s.code === 'cd')?.id || ss[0]?.id || '')
    })()
    void loadEntradas()
  }, [loadEntradas])

  function aplicarNota(n: { fornecedor: { nome: string; documento: string }; numero: string; serie: string; emissao: string; chave: string; valor_total_cents: number | null; itens: { codigo: string | null; descricao: string; ncm: string | null; quantidade: number; custo_cents: number; imeis?: string[] }[] }) {
    setFornNome(n.fornecedor.nome); setFornDoc(n.fornecedor.documento)
    setNumero(n.numero); setSerie(n.serie); setEmissao(n.emissao); setChave(n.chave); setTotalNota(n.valor_total_cents)
    const novos = n.itens.map((i) => ({ key: uid(), codigo: i.codigo, descricao: i.descricao, ncm: i.ncm, quantidade: i.quantidade, custo: centsStr(i.custo_cents), identificado: pedeImei(i.descricao, i.ncm), produto_tenfront: '', cor: corDaDescricao(i.descricao), unidades: (i.imeis ?? []).slice(0, i.quantidade).map((imei) => ({ imei, imei2: null, serial: null })) }))
    setItens(novos)
    setAtivo(novos.find((i) => i.identificado && i.unidades.length < i.quantidade)?.key ?? null)
    const vindos = novos.reduce((t, i) => t + i.unidades.length, 0)
    if (vindos) setMsg({ tone: 'warning', text: `${vindos} IMEIs vieram na própria nota. Confira com as caixas e complete os que faltam.` })
  }

  async function abrirXml(f: File | undefined) {
    if (!f) return
    setMsg(null)
    try {
      const txt = await f.text()
      setXml(txt); setOrigem('xml')
      aplicarNota(lerXml(txt))
    } catch (e) {
      setMsg({ tone: 'danger', text: (e as Error).message })
    } finally { if (xmlInput.current) xmlInput.current.value = '' }
  }

  async function fotoNota(files: FileList | null) {
    if (!files?.length || !supabase) return
    setMsg(null); setLendoNota(true)
    try {
      const imagens = await Promise.all([...files].slice(0, 4).map(reduzir))
      const { data, error } = await supabase.functions.invoke('ler-nota', { body: { imagens } })
      if (error || !data?.ok) throw new Error(data?.message ?? 'Não consegui ler a nota agora.')
      aplicarNota(data.nota)
      setXml(null); setOrigem('foto')
      setMsg({ tone: 'warning', text: 'Nota lida pela IA: confira fornecedor, quantidades e valores com o papel antes de enviar.' })
    } catch (e) {
      setMsg({ tone: 'danger', text: (e as Error).message })
    } finally {
      setLendoNota(false)
      if (fotoInput.current) fotoInput.current.value = ''
    }
  }

  const todos = useMemo(() => itens.flatMap((i) => i.unidades.flatMap((u) => [u.imei, u.imei2].filter(Boolean) as string[])), [itens])
  const itemAtivo = itens.find((i) => i.key === ativo)

  async function conferirEstoque(imei: string) {
    if (!supabase) return
    const { data } = await supabase.functions.invoke('tenfront', { body: { acao: 'estoque', busca: imei } })
    const achou = Boolean(data?.ok && (data.itens as { imei: string | null }[]).some((a) => a.imei === imei))
    if (achou) setItens((xs) => xs.map((i) => ({ ...i, unidades: i.unidades.map((u) => (u.imei === imei ? { ...u, noEstoque: true } : u)) })))
  }

  function adicionarUnidade(imei: string, imei2: string | null = null, serial: string | null = null) {
    setMsg(null)
    const alvo = itemAtivo ?? itens.find((i) => i.identificado && i.unidades.length < i.quantidade)
    if (!alvo) { setMsg({ tone: 'warning', text: 'Escolha o produto da nota em que esse IMEI entra.' }); return }
    if (todos.includes(imei)) { setMsg({ tone: 'warning', text: `IMEI ${imei} já está nesta entrada.` }); return }
    if (alvo.unidades.length >= alvo.quantidade) { setMsg({ tone: 'warning', text: `${alvo.descricao} já tem os ${alvo.quantidade} IMEIs da nota.` }); return }
    const atualizado = { ...alvo, unidades: [...alvo.unidades, { imei, imei2, serial }] }
    const novos = itens.map((i) => (i.key === alvo.key ? atualizado : i))
    setItens(novos)
    if (atualizado.unidades.length >= atualizado.quantidade) setAtivo(novos.find((i) => i.identificado && i.unidades.length < i.quantidade)?.key ?? null)
    else setAtivo(alvo.key)
    void conferirEstoque(imei)
  }

  function onCodigo(c: string) {
    const d = c.replace(/\D/g, '')
    if (ignorar.current && d === ignorar.current) { ignorar.current = null; return }
    if (d.length === 15) {
      if (!imeiValido(d)) { setMsg({ tone: 'warning', text: `O código ${d} não é um IMEI válido (dígito verificador). Confira na caixa.` }); return }
      adicionarUnidade(d)
    } else if (/^[A-Z0-9]{8,20}$/i.test(c.trim())) {
      adicionarUnidade(c.trim().toUpperCase(), null, c.trim().toUpperCase())
    } else setMsg({ tone: 'warning', text: `Código ${c} não parece IMEI nem número de série.` })
  }

  function onEtiqueta(e: Etiqueta) {
    if (e.imeis.length) { ignorar.current = e.imeis[0]; adicionarUnidade(e.imeis[0], e.imeis[1] ?? null, e.serial) }
    else if (e.serial) { ignorar.current = e.serial; adicionarUnidade(e.serial, null, e.serial) }
  }

  const set = (key: string, p: Partial<Item>) => setItens((xs) => xs.map((i) => (i.key === key ? { ...i, ...p } : i)))
  const total = itens.reduce((t, i) => t + i.quantidade * num(i.custo), 0)

  const problemas = useMemo(() => {
    const p: string[] = []
    if (!fornNome.trim()) p.push('fornecedor')
    if (!itens.length) p.push('pelo menos um produto')
    const faltam = itens.filter((i) => i.identificado && i.unidades.length !== i.quantidade)
    if (faltam.length) p.push(`IMEIs de ${faltam.map((i) => `${i.descricao} (${i.unidades.length}/${i.quantidade})`).join(', ')}`)
    if (itens.some((i) => i.identificado && (!i.produto_tenfront.trim() || !i.cor))) p.push('produto do Tenfront e cor de cada aparelho')
    if (chave && chave.replace(/\D/g, '').length !== 44) p.push('chave de acesso com 44 dígitos')
    return p
  }, [fornNome, itens, chave])

  async function enviar() {
    if (!supabase || problemas.length) return
    setEnviando(true); setMsg(null)
    const { error } = await supabase.rpc('criar_entrada_produtos', { p: {
      store_id: storeId, origem, xml,
      fornecedor: { nome: fornNome.trim(), documento: fornDoc.replace(/\D/g, '') },
      nota: { numero, serie, chave: chave.replace(/\D/g, ''), emissao, valor_total_cents: totalNota },
      itens: itens.map((i) => ({ codigo: i.codigo, descricao: i.descricao, ncm: i.ncm, quantidade: i.quantidade, custo_cents: num(i.custo), identificado: i.identificado, produto_tenfront: i.produto_tenfront.trim() || null, cor: i.cor || null, unidades: i.unidades.map(({ imei, imei2, serial }) => ({ imei, imei2, serial })) })),
      notes: obs,
    } })
    setEnviando(false)
    if (error) { setMsg({ tone: 'danger', text: `Não enviado: ${error.message}` }); return }
    setMsg({ tone: 'success', text: 'Entrada enviada. Depois da aprovação em Automação, o robô lança no Tenfront.' })
    setItens([]); setXml(null); setFornNome(''); setFornDoc(''); setNumero(''); setSerie(''); setChave(''); setEmissao(''); setTotalNota(null); setObs(''); setOrigem('manual')
    void loadEntradas()
  }

  return (
    <div className="mx-auto grid max-w-[1100px] gap-4 p-4 md:p-6">
      <PageHeader title="Entrada de produtos" subtitle="Nota de compra + IMEI de cada aparelho. O robô lança no Tenfront depois da aprovação." />
      {msg && <Alert tone={msg.tone} title={msg.text} />}

      <Card>
        <CardHeader title="1. Nota fiscal" subtitle="Importe o XML do fornecedor ou tire foto da nota (a IA lê os itens)." />
        <div className="grid gap-3 px-5 pb-5">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => xmlInput.current?.click()}><FileCode2 className="size-4" />Importar XML</Button>
            <Button type="button" variant="secondary" size="sm" loading={lendoNota} onClick={() => fotoInput.current?.click()}><ImageUp className="size-4" />Foto da nota (IA)</Button>
            <input ref={xmlInput} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={(e) => void abrirXml(e.target.files?.[0])} />
            <input ref={fotoInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void fotoNota(e.target.files)} />
            {origem !== 'manual' && <Badge tone="info">{origem === 'xml' ? 'Dados do XML' : 'Lido por IA: conferir'}</Badge>}
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-sm"><span className="text-muted">Loja que recebe</span>
              <select className={selectCls} value={storeId} onChange={(e) => setStoreId(e.target.value)}>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </label>
            <Input label="Fornecedor" value={fornNome} onChange={(e) => setFornNome(e.target.value)} />
            <Input label="CNPJ / CPF" inputMode="numeric" value={fornDoc} onChange={(e) => setFornDoc(e.target.value)} />
            <Input label="Número da nota" value={numero} onChange={(e) => setNumero(e.target.value)} />
            <Input label="Série" value={serie} onChange={(e) => setSerie(e.target.value)} />
            <Input label="Emissão" type="date" value={emissao} onChange={(e) => setEmissao(e.target.value)} />
          </div>
          <Input label="Chave de acesso (44 dígitos)" inputMode="numeric" value={chave} onChange={(e) => setChave(e.target.value)} />
        </div>
      </Card>

      <Card>
        <CardHeader title="2. Produtos e IMEIs" subtitle="Toque no produto e tire foto da caixa ou bipe o código do IMEI. Cada unidade recebe um IMEI."
          action={<Button type="button" size="sm" variant="secondary" onClick={() => { const k = uid(); setItens((xs) => [...xs, { key: k, codigo: null, descricao: '', ncm: null, quantidade: 1, custo: '', identificado: true, produto_tenfront: '', cor: '', unidades: [] }]); setAtivo(k) }}><Plus className="size-4" />Produto</Button>} />
        <div className="grid gap-3 px-5 pb-5">
          {itens.some((i) => i.identificado) && (
            <div className="sticky top-2 z-10 rounded-xl border border-line bg-surface p-3 shadow-sm">
              <p className="mb-2 text-sm">{itemAtivo ? <>Lendo IMEIs de <b>{itemAtivo.descricao || 'produto'}</b> ({itemAtivo.unidades.length}/{itemAtivo.quantidade})</> : 'Todos os IMEIs lidos. Toque num produto para corrigir.'}</p>
              <LeitorCodigo continuo onCodigo={onCodigo} onEtiqueta={onEtiqueta} />
            </div>
          )}
          {!itens.length && <p className="text-sm text-muted">Importe o XML, tire foto da nota ou adicione os produtos à mão.</p>}
          {itens.map((i) => (
            <div key={i.key} className={cn('grid gap-2 rounded-xl border p-3', ativo === i.key ? 'border-primary' : 'border-line')} onClick={() => i.identificado && setAtivo(i.key)}>
              <div className="flex items-start gap-2">
                <div className="flex-1"><Input label="Produto" value={i.descricao} onChange={(e) => set(i.key, { descricao: e.target.value })} /></div>
                <Button type="button" size="sm" variant="ghost" aria-label="Remover produto" onClick={(e) => { e.stopPropagation(); setItens((xs) => xs.filter((x) => x.key !== i.key)) }}><Trash2 className="size-4" /></Button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <Input label="Qtd." inputMode="numeric" value={String(i.quantidade)} onChange={(e) => set(i.key, { quantidade: Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1) })} />
                <Input label="Custo unit. (R$)" inputMode="decimal" value={i.custo} onChange={(e) => set(i.key, { custo: e.target.value })} />
                <label className="flex items-end gap-2 pb-3 text-sm"><input type="checkbox" checked={i.identificado} onChange={(e) => set(i.key, { identificado: e.target.checked, unidades: e.target.checked ? i.unidades : [] })} />Tem IMEI/serial</label>
              </div>
              {i.identificado && (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <ProdutoTenfront value={i.produto_tenfront} sugestao={i.descricao} onChange={(v) => set(i.key, { produto_tenfront: v })} />
                  <label className="grid gap-1.5 text-sm"><span className="font-medium text-ink">Cor</span>
                    <select className={selectCls} value={i.cor} onChange={(e) => set(i.key, { cor: e.target.value })}><option value="">Escolha</option>{CORES.map((c) => <option key={c}>{c}</option>)}</select>
                  </label>
                </div>
              )}
              {i.identificado && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={i.unidades.length === i.quantidade ? 'success' : 'warning'}>{i.unidades.length}/{i.quantidade} IMEIs</Badge>
                  {i.unidades.map((u) => (
                    <span key={u.imei} className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-xs', u.noEstoque ? 'border-warning text-warning' : 'border-line')}>
                      {u.imei}{u.imei2 ? ` / ${u.imei2}` : ''}{u.noEstoque ? ' · já no estoque' : ''}
                      <button type="button" aria-label="Tirar IMEI" onClick={(e) => { e.stopPropagation(); set(i.key, { unidades: i.unidades.filter((x) => x.imei !== u.imei) }); setAtivo(i.key) }}><X className="size-3" /></button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="3. Conferir e enviar" />
        <div className="grid gap-3 px-5 pb-5">
          <div className="flex flex-wrap gap-4 text-sm">
            <span>Itens: <b>{itens.reduce((t, i) => t + i.quantidade, 0)}</b></span>
            <span>Total dos itens: <b>{brl(total)}</b></span>
            {totalNota != null && <span className={cn(totalNota !== total && 'text-warning')}>Total da nota: <b>{brl(totalNota)}</b>{totalNota !== total ? ' (diferença: impostos, frete ou leitura)' : ''}</span>}
          </div>
          <Input label="Observação interna (opcional)" value={obs} onChange={(e) => setObs(e.target.value)} />
          {problemas.length > 0 && <p className="text-sm text-muted">Falta: {problemas.join('; ')}.</p>}
          <Button type="button" disabled={problemas.length > 0 || !storeId} loading={enviando} onClick={() => void enviar()}><Send className="size-4" />Enviar para aprovação</Button>
        </div>
      </Card>

      <Card>
        <CardHeader title="Entradas recentes" />
        <div className="grid gap-2 px-5 pb-5">
          {entradas === null ? <Skeleton className="h-16" /> : !entradas.length ? <p className="text-sm text-muted">Nenhuma entrada ainda.</p> : entradas.map((e) => {
            const st = STATUS[e.job_status ?? ''] ?? { label: e.status, tone: 'neutral' as const }
            return (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 text-sm">
                <div><b>{e.fornecedor?.nome}</b>{e.nota?.numero ? ` · NF ${e.nota.numero}` : ''}<div className="text-xs text-muted">{formatDateTime(e.created_at)} · {brl(e.total_cents)}{e.tenfront_ref ? ` · ${e.tenfront_ref}` : ''}</div></div>
                <Badge tone={st.tone}>{st.label}</Badge>
              </div>
            )
          })}
        </div>
      </Card>
    </div>
  )
}
