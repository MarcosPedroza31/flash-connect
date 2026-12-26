import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { formatBRL, formatDateTime, formatPhone } from '@/lib/format'
import type { Simulacao } from '@/lib/simulacao'
import { Alert, Badge, Card, CardHeader, Input, Skeleton } from '@/components/ui'

/** Lista de simulações salvas. O banco só devolve as do próprio vendedor, ou todas para quem vê todas as vendas. */
export function SimulacoesSalvas({ lojas, onAbrir }: { lojas: { id: string; name: string }[]; onAbrir: (s: Simulacao) => void }) {
  const [q, setQ] = useState('')
  const [lista, setLista] = useState<Simulacao[] | null>(null)
  const [erro, setErro] = useState(false)

  useEffect(() => {
    if (!supabase) return
    let vale = true
    const t = setTimeout(async () => {
      let query = supabase!.from('simulations').select('*').order('updated_at', { ascending: false }).limit(50)
      const termo = q.trim().replace(/[%_\\*]/g, '')
      const digitos = termo.replace(/\D/g, '')
      if (digitos.length >= 3) query = query.ilike('customer_phone', `%${digitos}%`)
      else if (termo) query = query.ilike('customer_name', `%${termo}%`)
      const { data, error } = await query
      if (!vale) return
      setErro(Boolean(error))
      setLista((data ?? []) as Simulacao[])
    }, q ? 300 : 0)
    return () => { vale = false; clearTimeout(t) }
  }, [q])

  return (
    <Card className="mb-4">
      <CardHeader title="Simulações salvas" subtitle="As 50 mais recentes; busque para achar outras" />
      <div className="grid gap-2 p-5 pt-3">
        <Input id="sim-busca" placeholder="Nome ou telefone do cliente" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        {!lista && <Skeleton className="h-16" />}
        {erro && <Alert tone="danger" title="Não foi possível carregar as simulações. Tente novamente." />}
        {!erro && lista?.length === 0 && <p className="text-sm text-muted">{q ? 'Nenhuma simulação encontrada.' : 'Nenhuma simulação salva ainda.'}</p>}
        <div className="grid max-h-96 gap-2 overflow-auto">
          {lista?.map((s) => (
            <button key={s.id} onClick={() => onAbrir(s)} className="rounded-xl bg-bg px-3 py-2 text-left text-sm">
              <span className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold">{s.customer_name}</span>
                <span className="flex items-center gap-2">{s.sale_request_id && <Badge tone="success">Virou venda</Badge>}<span className="tabular font-semibold">{formatBRL(s.quote.total)}</span></span>
              </span>
              <span className="block truncate text-muted">{s.quote.itens.map((i) => i.nome).join(', ') || 'Só troca'}</span>
              <span className="block text-xs text-muted">{[formatDateTime(s.updated_at), lojas.find((l) => l.id === s.store_id)?.name, s.seller_name, s.customer_phone && formatPhone(s.customer_phone)].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </div>
      </div>
    </Card>
  )
}
