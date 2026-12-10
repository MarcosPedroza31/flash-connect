import { useCallback, useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/lib/auth'
import { formatBRL } from '@/lib/format'
import { Alert, Button, Card, CardHeader, Input, PageHeader, Skeleton } from '@/components/ui'
import { cn } from '@/lib/utils'

// Regras usadas pelo Simulador: comissões por loja, taxas de cartão,
// tabela de troca e avarias. Ler: todos da organização. Alterar: comissoes.gerir (RLS).

type Store = { id: string; code: string; name: string }
type Rule = {
  store_id: string
  venda_celular_pct: number; compra_usado_pct: number; venda_acessorio_pct: number; manutencao_pct: number
  desconto_max_vista_pct: number; bonus_salvo_vista_pct: number; bonus_salvo_cartao_pct: number
}
type FeeTable = { id: string; name: string; active: boolean }
type Fee = { table_id: string; installments: number; bank_rate: number; client_rate: number; max_discount: number | null }
type Trade = { id?: string; brand: string; model: string; storage: string; min_value: number; max_value: number; active: boolean; damages?: Record<string, number> }
type Damage = { id?: string; name: string; kind: 'fixo' | 'pct'; value: number; active: boolean }

const num = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.')) || 0
const pctNum = (s: string) => Number(String(s).replace(',', '.')) || 0

const RULE_FIELDS: { key: keyof Omit<Rule, 'store_id'>; label: string; hint: string }[] = [
  { key: 'venda_celular_pct', label: 'Venda de celular (%)', hint: 'sobre o valor do aparelho' },
  { key: 'venda_acessorio_pct', label: 'Venda de acessório (%)', hint: 'sobre o valor do acessório' },
  { key: 'manutencao_pct', label: 'Manutenção (%)', hint: 'sobre o valor do serviço' },
  { key: 'compra_usado_pct', label: 'Troca: bônus sobre o que economizou (%)', hint: 'do valor abaixo do máximo da tabela de troca' },
  { key: 'desconto_max_vista_pct', label: 'Desconto máximo à vista (%)', hint: 'no pix ou dinheiro' },
  { key: 'bonus_salvo_vista_pct', label: 'Bônus do desconto não dado, à vista (%)', hint: 'do desconto que o vendedor segurou' },
  { key: 'bonus_salvo_cartao_pct', label: 'Bônus do desconto não dado, cartão (%)', hint: 'da diferença entre taxa padrão e real que não virou desconto' },
]

function RulesCard({ stores, rules, can, reload }: { stores: Store[]; rules: Rule[]; can: boolean; reload: () => void }) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? '')
  const rule = rules.find((r) => r.store_id === storeId)
  const [vals, setVals] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; t: string } | null>(null)
  useEffect(() => { setVals(rule ? Object.fromEntries(RULE_FIELDS.map((f) => [f.key, String(rule[f.key]).replace('.', ',')])) : {}) ; setMsg(null) }, [rule])
  async function save() {
    if (!supabase || !rule) return
    const patch = Object.fromEntries(RULE_FIELDS.map((f) => [f.key, pctNum(vals[f.key] ?? '0')]))
    const { error } = await supabase.from('commission_rules').update({ ...patch, updated_at: new Date().toISOString() }).eq('store_id', storeId)
    setMsg(error ? { tone: 'danger', t: error.message } : { tone: 'success', t: 'Regras salvas.' })
    if (!error) reload()
  }
  return (
    <Card>
      <CardHeader title="Comissões por loja" subtitle="Usadas no simulador para mostrar ao vendedor quanto ele ganha em cada venda" />
      <div className="grid gap-3 p-5 pt-2">
        <div className="flex flex-wrap gap-2">
          {stores.map((s) => (
            <button key={s.id} onClick={() => setStoreId(s.id)} className={cn('h-9 rounded-xl px-3 text-sm font-semibold', storeId === s.id ? 'bg-primary text-primary-ink' : 'bg-ink/6 text-muted')}>{s.name}</button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {RULE_FIELDS.map((f) => (
            <Input key={f.key} id={`rule-${f.key}`} label={f.label} hint={f.hint} inputMode="decimal" disabled={!can}
              value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
          ))}
        </div>
        {msg && <Alert tone={msg.tone} title={msg.t} />}
        {can && <div><Button onClick={save}>Salvar regras da loja</Button></div>}
      </div>
    </Card>
  )
}

function FeesCard({ tables, fees, can, reload }: { tables: FeeTable[]; fees: Fee[]; can: boolean; reload: () => void }) {
  const [tableId, setTableId] = useState(tables[0]?.id ?? '')
  const [rows, setRows] = useState<{ n: string; b: string; c: string; m: string }[]>([])
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; t: string } | null>(null)
  const [newName, setNewName] = useState('')
  useEffect(() => {
    setRows(fees.filter((f) => f.table_id === tableId).sort((a, b) => a.installments - b.installments).map((f) => ({
      n: String(f.installments), b: String(f.bank_rate).replace('.', ','), c: String(f.client_rate).replace('.', ','), m: f.max_discount == null ? '' : String(f.max_discount).replace('.', ','),
    })))
    setMsg(null)
  }, [tableId, fees])
  async function save() {
    if (!supabase || !tableId) return
    const clean = rows.filter((r) => Number(r.n) >= 1).map((r) => ({
      table_id: tableId, installments: Number(r.n), bank_rate: pctNum(r.b), client_rate: pctNum(r.c), max_discount: r.m.trim() === '' ? null : pctNum(r.m),
    }))
    const del = await supabase.from('card_fees').delete().eq('table_id', tableId)
    const ins = del.error ? del : await supabase.from('card_fees').insert(clean)
    setMsg(ins.error ? { tone: 'danger', t: ins.error.message } : { tone: 'success', t: 'Taxas salvas.' })
    if (!ins.error) reload()
  }
  async function addTable() {
    if (!supabase || !newName.trim()) return
    const { data: org } = await supabase.rpc('current_org_id')
    const { error } = await supabase.from('card_fee_tables').insert({ organization_id: org, name: newName.trim() })
    setMsg(error ? { tone: 'danger', t: error.message } : null)
    if (!error) { setNewName(''); reload() }
  }
  return (
    <Card>
      <CardHeader title="Taxas de cartão" subtitle="Taxa real do banco, taxa padrão usada com o cliente e desconto máximo por parcela" />
      <div className="grid gap-3 p-5 pt-2">
        <div className="flex flex-wrap gap-2">
          {tables.map((t) => (
            <button key={t.id} onClick={() => setTableId(t.id)} className={cn('h-9 rounded-xl px-3 text-sm font-semibold', tableId === t.id ? 'bg-primary text-primary-ink' : 'bg-ink/6 text-muted')}>{t.name}</button>
          ))}
        </div>
        {can && (
          <div className="flex gap-2">
            <div className="flex-1"><Input id="nova-maquina" placeholder="Nova maquininha ou bandeira" value={newName} onChange={(e) => setNewName(e.target.value)} /></div>
            <Button variant="secondary" onClick={addTable}><Plus className="size-4" aria-hidden />Criar</Button>
          </div>
        )}
        {tableId && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted">
                <tr><th className="py-2 pr-2">Parcelas</th><th className="pr-2">Taxa do banco (%)</th><th className="pr-2">Taxa padrão (%)</th><th className="pr-2">Desconto máx. (%)</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {(['n', 'b', 'c', 'm'] as const).map((k) => (
                      <td key={k} className="py-1 pr-2">
                        <input aria-label={k} disabled={!can} inputMode="decimal" value={r[k]} placeholder={k === 'm' ? 'diferença' : ''}
                          onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))}
                          className="tabular h-9 w-full min-w-16 rounded-lg border border-line bg-surface px-2" />
                      </td>
                    ))}
                    <td>{can && <button aria-label="Remover parcela" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="p-2 text-muted"><Trash2 className="size-4" /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {msg && <Alert tone={msg.tone} title={msg.t} />}
        {can && tableId && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setRows([...rows, { n: String(rows.length + 1), b: '', c: '', m: '' }])}><Plus className="size-4" aria-hidden />Parcela</Button>
            <Button onClick={save}>Salvar taxas</Button>
          </div>
        )}
      </div>
    </Card>
  )
}

function TradeCard({ trades, can, reload }: { trades: Trade[]; can: boolean; reload: () => void }) {
  const empty = { brand: '', model: '', storage: '', min: '', max: '' }
  const [f, setF] = useState(empty)
  const [q, setQ] = useState('')
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; t: string } | null>(null)
  async function add() {
    if (!supabase || !f.brand.trim() || !f.model.trim()) return
    const { data: org } = await supabase.rpc('current_org_id')
    const row = { organization_id: org, brand: f.brand.trim(), model: f.model.trim(), storage: f.storage.trim(), min_value: num(f.min), max_value: num(f.max), updated_at: new Date().toISOString() }
    if (row.max_value < row.min_value) { setMsg({ tone: 'danger', t: 'O valor máximo precisa ser maior ou igual ao mínimo.' }); return }
    const { error } = await supabase.from('trade_in_prices').upsert(row, { onConflict: 'organization_id,brand,model,storage' })
    setMsg(error ? { tone: 'danger', t: error.message } : { tone: 'success', t: 'Aparelho salvo na tabela de troca.' })
    if (!error) { setF(empty); reload() }
  }
  async function remove(id?: string) {
    if (!supabase || !id) return
    const { error } = await supabase.from('trade_in_prices').update({ active: false }).eq('id', id)
    if (!error) reload()
  }
  const list = trades.filter((t) => t.active && `${t.brand} ${t.model} ${t.storage}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <Card>
      <CardHeader title="Tabela de troca" subtitle="Quanto a loja paga, no mínimo e no máximo, pelo aparelho do cliente" />
      <div className="grid gap-3 p-5 pt-2">
        {can && (
          <div className="grid gap-2 sm:grid-cols-6">
            <Input id="t-brand" placeholder="Marca" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} />
            <div className="sm:col-span-2"><Input id="t-model" placeholder="Modelo" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /></div>
            <Input id="t-storage" placeholder="Memória" value={f.storage} onChange={(e) => setF({ ...f, storage: e.target.value })} />
            <Input id="t-min" placeholder="Mín. R$" inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
            <Input id="t-max" placeholder="Máx. R$" inputMode="decimal" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} />
          </div>
        )}
        {can && <div><Button onClick={add}><Plus className="size-4" aria-hidden />Salvar aparelho</Button></div>}
        {msg && <Alert tone={msg.tone} title={msg.t} />}
        <Input id="t-busca" placeholder="Buscar na tabela" value={q} onChange={(e) => setQ(e.target.value)} />
        {list.length === 0 ? <p className="text-sm text-muted">Nenhum aparelho cadastrado na tabela de troca ainda.</p> : (
          <ul className="divide-y divide-line text-sm">
            {list.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">{t.brand} {t.model} {t.storage}{t.damages && Object.keys(t.damages).length > 0 && <span className="text-muted"> · {Object.keys(t.damages).length} avarias</span>}</span>
                <span className="tabular flex items-center gap-2">{formatBRL(t.min_value)} a {formatBRL(t.max_value)}
                  {can && <button aria-label="Remover" onClick={() => remove(t.id)} className="p-1 text-muted"><Trash2 className="size-4" /></button>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

function DamagesCard({ damages, can, reload }: { damages: Damage[]; can: boolean; reload: () => void }) {
  const [f, setF] = useState({ name: '', kind: 'fixo' as 'fixo' | 'pct', value: '' })
  const [msg, setMsg] = useState<string | null>(null)
  async function add() {
    if (!supabase || !f.name.trim()) return
    const { data: org } = await supabase.rpc('current_org_id')
    const { error } = await supabase.from('trade_in_damages').upsert({ organization_id: org, name: f.name.trim(), kind: f.kind, value: num(f.value), active: true }, { onConflict: 'organization_id,name' })
    setMsg(error ? error.message : null)
    if (!error) { setF({ name: '', kind: 'fixo', value: '' }); reload() }
  }
  async function remove(id?: string) {
    if (!supabase || !id) return
    const { error } = await supabase.from('trade_in_damages').update({ active: false }).eq('id', id)
    if (!error) reload()
  }
  return (
    <Card>
      <CardHeader title="Avarias" subtitle="O valor de cada avaria por modelo vem da tabela de troca; o valor aqui é o padrão para modelos sem valor próprio" />
      <div className="grid gap-3 p-5 pt-2">
        {can && (
          <div className="grid gap-2 sm:grid-cols-4">
            <div className="sm:col-span-2"><Input id="d-name" placeholder="Ex.: Tela trincada" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <select aria-label="Tipo" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'fixo' | 'pct' })} className="h-11 rounded-xl border border-line bg-surface px-3">
              <option value="fixo">R$ fixo</option><option value="pct">% do valor</option>
            </select>
            <Input id="d-value" placeholder="Valor" inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
          </div>
        )}
        {can && <div><Button onClick={add}><Plus className="size-4" aria-hidden />Salvar avaria</Button></div>}
        {msg && <Alert tone="danger" title={msg} />}
        {damages.filter((d) => d.active).length === 0 ? <p className="text-sm text-muted">Nenhuma avaria cadastrada.</p> : (
          <ul className="divide-y divide-line text-sm">
            {damages.filter((d) => d.active).map((d) => (
              <li key={d.id} className="flex items-center justify-between py-2">
                <span>{d.name}</span>
                <span className="tabular flex items-center gap-2">{d.kind === 'fixo' ? `− ${formatBRL(d.value)}` : `− ${String(d.value).replace('.', ',')}%`}
                  {can && <button aria-label="Remover" onClick={() => remove(d.id)} className="p-1 text-muted"><Trash2 className="size-4" /></button>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

export function Comissoes() {
  const { can } = useAuth()
  const gerir = can('comissoes.gerir')
  const [d, setD] = useState<{ stores: Store[]; rules: Rule[]; tables: FeeTable[]; fees: Fee[]; trades: Trade[]; damages: Damage[] } | null>(null)
  const load = useCallback(async () => {
    if (!supabase) return
    const [s, r, t, f, tr, dm] = await Promise.all([
      supabase.from('stores').select('id, code, name').eq('active', true).order('name'),
      supabase.from('commission_rules').select('*'),
      supabase.from('card_fee_tables').select('id, name, active').eq('active', true).order('name'),
      supabase.from('card_fees').select('*'),
      supabase.from('trade_in_prices').select('*').order('brand').order('model'),
      supabase.from('trade_in_damages').select('*').order('name'),
    ])
    const n = <T,>(rows: unknown) => (rows ?? []) as T[]
    setD({
      stores: n<Store>(s.data),
      rules: n<Rule>(r.data).map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'store_id' ? v : Number(v)])) as unknown as Rule),
      tables: n<FeeTable>(t.data),
      fees: n<Fee>(f.data).map((x) => ({ ...x, bank_rate: Number(x.bank_rate), client_rate: Number(x.client_rate), max_discount: x.max_discount == null ? null : Number(x.max_discount) })),
      trades: n<Trade>(tr.data).map((x) => ({ ...x, min_value: Number(x.min_value), max_value: Number(x.max_value) })),
      damages: n<Damage>(dm.data).map((x) => ({ ...x, value: Number(x.value) })),
    })
  }, [])
  useEffect(() => { void load() }, [load])
  return (
    <>
      <PageHeader title="Comissões e regras" subtitle={gerir ? 'Regras que o simulador usa para calcular desconto, troca e comissão' : 'Regras de comissão da sua loja'} />
      {!d ? <Skeleton className="h-72" /> : (
        <div className="grid gap-4">
          <RulesCard stores={d.stores.filter((s) => s.code !== 'cd')} rules={d.rules} can={gerir} reload={load} />
          <FeesCard tables={d.tables} fees={d.fees} can={gerir} reload={load} />
          <TradeCard trades={d.trades} can={gerir} reload={load} />
          <DamagesCard damages={d.damages} can={gerir} reload={load} />
        </div>
      )}
    </>
  )
}
