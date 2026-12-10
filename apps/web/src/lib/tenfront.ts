import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

// Resposta da Edge Function `tenfront` (leitura da API oficial v2 do Tenfront).
// Valores em centavos, como o Tenfront entrega.
export type Periodo = { de: string; ate: string; total_cents: number; vendas: number; ticket_medio_cents: number; lucro_cents?: number }
export type Grupo = { nome: string; total_cents: number; vendas: number }
export type VendasTenfront =
  | { ok: false; code?: string; message: string }
  | {
      ok: true
      escopo: 'todas' | 'proprias'
      atualizado_em: string
      lojas_lidas: string[]
      erros: string[]
      hoje: Periodo
      semana: Periodo
      mes: Periodo
      por_dia: { dia: string; total_cents: number }[]
      por_loja: Grupo[]
      por_vendedor: Grupo[]
      ultimas: { id: string; sequencia: number | null; loja: string; vendedor: string | null; criado_em: string; total_cents: number; produtos: string }[]
    }

export function useVendasTenfront(enabled: boolean) {
  const [data, setData] = useState<VendasTenfront | null>(null)
  const [loading, setLoading] = useState(false)
  const load = useCallback(async () => {
    if (!supabase) return
    setLoading(true)
    const { data, error } = await supabase.functions.invoke<VendasTenfront>('tenfront', { body: { acao: 'vendas' } })
    setData(error ? { ok: false, message: 'Não foi possível ler o Tenfront agora. Tente de novo em instantes.' } : data)
    setLoading(false)
  }, [])
  useEffect(() => { if (enabled) void load() }, [enabled, load])
  return { data, loading, reload: load }
}

export const cents = (v: number) => v / 100
