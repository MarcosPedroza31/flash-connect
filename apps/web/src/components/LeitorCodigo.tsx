import { useEffect, useRef, useState } from 'react'
import { Camera, ImageUp, ScanLine, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Alert, Button } from '@/components/ui'
import { cn } from '@/lib/utils'

// Leitor de código: câmera (código de barras de IMEI, serial, EAN, QR) e foto do
// fundo da caixa lida pela IA (Edge Function `ler-etiqueta`). Só devolve o código;
// quem chama decide o que fazer (buscar no estoque, adicionar na venda).

export type Etiqueta = { imeis: string[]; serial: string | null; modelo: string | null; memoria: string | null; cor: string | null; imeis_invalidos?: string[] }

// IMEI tem 15 dígitos e dígito verificador de Luhn.
export function imeiValido(s: string) {
  if (!/^\d{15}$/.test(s)) return false
  let sum = 0
  for (let i = 0; i < 15; i++) {
    let d = Number(s[14 - i])
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return sum % 10 === 0
}

async function reduzir(file: File): Promise<{ data: string; media_type: string }> {
  const img = await createImageBitmap(file)
  const max = 1600
  const k = Math.min(1, max / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  const url = c.toDataURL('image/jpeg', 0.85)
  return { data: url.split(',')[1], media_type: 'image/jpeg' }
}

export function LeitorCodigo({ onCodigo, onEtiqueta, className, continuo }: { onCodigo: (codigo: string) => void; onEtiqueta?: (e: Etiqueta) => void; className?: string; /** Câmera fica aberta lendo um código atrás do outro (entrada de várias unidades). */ continuo?: boolean }) {
  const [camera, setCamera] = useState(false)
  const [lendo, setLendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [etiqueta, setEtiqueta] = useState<Etiqueta | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const cb = useRef(onCodigo)
  const ultimo = useRef({ txt: '', em: 0 })
  cb.current = onCodigo

  useEffect(() => {
    if (!camera || !video.current) return
    let stop: (() => void) | null = null
    let ativo = true
    void (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        const reader = new BrowserMultiFormatReader()
        const controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current!, (res) => {
          if (!res || !ativo) return
          const txt = res.getText().trim()
          if (continuo) {
            const agora = Date.now()
            if (txt === ultimo.current.txt && agora - ultimo.current.em < 3000) return
            ultimo.current = { txt, em: agora }
            navigator.vibrate?.(60)
            cb.current(txt)
            return
          }
          ativo = false
          controls.stop()
          setCamera(false)
          cb.current(txt)
        })
        stop = () => controls.stop()
        if (!ativo) controls.stop()
      } catch {
        setErro('Não foi possível abrir a câmera. Permita o acesso à câmera no navegador.')
        setCamera(false)
      }
    })()
    return () => { ativo = false; stop?.() }
  }, [camera, continuo])

  async function foto(f: File | undefined) {
    if (!f || !supabase) return
    setErro(null); setEtiqueta(null); setLendo(true)
    try {
      const img = await reduzir(f)
      const { data, error } = await supabase.functions.invoke('ler-etiqueta', { body: { imagem: img.data, media_type: img.media_type } })
      if (error || !data?.ok) throw new Error(data?.message ?? 'Não consegui ler a foto agora.')
      const e = data.etiqueta as Etiqueta
      setEtiqueta(e)
      onEtiqueta?.(e)
      if (onEtiqueta && continuo) return
      if (e.imeis.length === 1) onCodigo(e.imeis[0])
      else if (!e.imeis.length && e.serial) onCodigo(e.serial)
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setLendo(false)
      if (file.current) file.current.value = ''
    }
  }

  return (
    <div className={cn('grid gap-2', className)}>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => { setErro(null); setCamera((c) => !c) }}>
          {camera ? <X className="size-4" /> : <ScanLine className="size-4" />}{camera ? 'Fechar câmera' : 'Escanear código'}
        </Button>
        <Button type="button" variant="secondary" size="sm" loading={lendo} onClick={() => file.current?.click()}>
          <ImageUp className="size-4" />Foto da caixa (IA)
        </Button>
        <input ref={file} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void foto(e.target.files?.[0])} />
      </div>
      {camera && (
        <div className="relative overflow-hidden rounded-xl bg-black">
          <video ref={video} className="aspect-video w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-primary/80" />
          <p className="absolute bottom-2 left-0 right-0 text-center text-xs text-white/80"><Camera className="mr-1 inline size-3" />Aponte para o código de barras do IMEI ou serial</p>
        </div>
      )}
      {erro && <Alert tone="warning" title={erro} />}
      {etiqueta && (
        <div className="rounded-xl bg-ink/5 p-3 text-sm">
          <div className="font-medium text-ink">{[etiqueta.modelo, etiqueta.memoria, etiqueta.cor].filter(Boolean).join(' · ') || 'Etiqueta lida'}</div>
          {etiqueta.imeis.length === 0 && !etiqueta.serial && <div className="text-xs text-muted">Nenhum IMEI ou serial legível. Tente outra foto, mais perto e sem reflexo.</div>}
          <div className="mt-1 flex flex-wrap gap-1.5">
            {etiqueta.imeis.map((i) => <button key={i} type="button" className="rounded-full border border-line bg-surface px-2.5 py-1 font-mono text-xs" onClick={() => onCodigo(i)}>IMEI {i}</button>)}
            {etiqueta.serial && <button type="button" className="rounded-full border border-line bg-surface px-2.5 py-1 font-mono text-xs" onClick={() => onCodigo(etiqueta.serial!)}>Serial {etiqueta.serial}</button>}
          </div>
          {!!etiqueta.imeis_invalidos?.length && <div className="mt-1 text-xs text-warning">Lido mas com dígito verificador errado (confira na caixa): {etiqueta.imeis_invalidos.join(', ')}</div>}
          <div className="mt-1 text-xs text-muted">Leitura por IA: confira o número com a caixa antes de vender.</div>
        </div>
      )}
    </div>
  )
}
