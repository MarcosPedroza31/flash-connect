import { supabase } from '@/lib/supabase'

// Chave pública VAPID (pode ficar no código; a privada fica só no segredo da função `notificar`).
export const VAPID_PUBLIC_KEY = 'BF4522hzsFhwRYJzH-l2b_Y9AuyKm7qW2yfTeqX8MM45t8keF1fvFkcXifDmuPGzjyt5Ae9orUhnblcl31DEzkA'

export type TipoPush = 'vendas' | 'resumo_vendas' | 'caixa' | 'contas'
export type PrefsPush = { tipos: TipoPush[]; lojas: string[] }
export const PREFS_PADRAO: PrefsPush = { tipos: ['vendas', 'resumo_vendas', 'caixa', 'contas'], lojas: [] }

export type EstadoPush =
  | 'sem_suporte'      // navegador sem Push API
  | 'instalar'         // iPhone no Safari: precisa adicionar à Tela de Início
  | 'app_nativo'       // dentro do app da App Store/TestFlight (push nativo ainda não ligado)
  | 'bloqueado'        // permissão negada nos ajustes
  | 'desativado'
  | 'ativado'

export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
/** Rodando dentro do app nativo (Capacitor), que carrega este mesmo site. */
export const isAppNativo = () => (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

async function registro() {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.ready)
}

export async function estadoAtual(): Promise<{ estado: EstadoPush; sub: PushSubscription | null }> {
  if (isAppNativo()) return { estado: 'app_nativo', sub: null }
  if (isIOS() && !isStandalone()) return { estado: 'instalar', sub: null }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { estado: 'sem_suporte', sub: null }
  if (Notification.permission === 'denied') return { estado: 'bloqueado', sub: null }
  const reg = await registro()
  const sub = (await reg?.pushManager.getSubscription()) ?? null
  return { estado: sub && Notification.permission === 'granted' ? 'ativado' : 'desativado', sub }
}

/** Precisa ser chamado a partir de um toque do usuário (exigência do iPhone). */
export async function ativar(profileId: string): Promise<{ ok: boolean; message?: string; prefs?: PrefsPush }> {
  if (!supabase) return { ok: false, message: 'Sem conexão com o servidor.' }
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return { ok: false, message: 'Permissão negada. Libere em Ajustes › Notificações › Flash Connect.' }
  const reg = await registro()
  if (!reg) return { ok: false, message: 'O app ainda não terminou de carregar. Tente de novo em instantes.' }
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) }))
  const j = sub.toJSON()
  const { data: atual } = await supabase.from('push_subscriptions').select('prefs').eq('endpoint', sub.endpoint).maybeSingle()
  const prefs = (atual?.prefs as PrefsPush | undefined) ?? PREFS_PADRAO
  const { error } = await supabase.from('push_subscriptions').upsert({
    profile_id: profileId, endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? '', auth: j.keys?.auth ?? '',
    user_agent: navigator.userAgent.slice(0, 200), prefs, updated_at: new Date().toISOString(),
  }, { onConflict: 'endpoint' })
  if (error) return { ok: false, message: `Não foi possível salvar a inscrição: ${error.message}` }
  return { ok: true, prefs }
}

export async function desativar() {
  const { sub } = await estadoAtual()
  if (!sub) return
  if (supabase) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

export async function lerPrefs(endpoint: string): Promise<PrefsPush> {
  if (!supabase) return PREFS_PADRAO
  const { data } = await supabase.from('push_subscriptions').select('prefs').eq('endpoint', endpoint).maybeSingle()
  return (data?.prefs as PrefsPush | undefined) ?? PREFS_PADRAO
}

export async function salvarPrefs(endpoint: string, prefs: PrefsPush) {
  if (!supabase) return
  await supabase.from('push_subscriptions').update({ prefs, updated_at: new Date().toISOString() }).eq('endpoint', endpoint)
}

export async function enviarTeste(): Promise<string> {
  if (!supabase) return 'Sem conexão com o servidor.'
  const { data, error } = await supabase.functions.invoke<{ ok: boolean; message: string }>('notificar', { body: { acao: 'teste' } })
  if (error) return 'Não foi possível enviar o teste agora.'
  return data?.message ?? 'Teste enviado.'
}
