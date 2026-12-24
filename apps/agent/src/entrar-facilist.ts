// Abre o Chrome do robô no Facilist para a pessoa entrar. Não lê preço nem senha.
// Termina quando a janela é fechada.
import { chromium } from 'playwright'
import { PERFIL_FACILIST, URL_FACILIST } from './jobs/facilist.ts'

const ctx = await chromium.launchPersistentContext(PERFIL_FACILIST, { channel: 'chrome', headless: false, viewport: { width: 1280, height: 860 } })
const p = ctx.pages()[0] ?? await ctx.newPage()
await p.goto(URL_FACILIST, { waitUntil: 'domcontentloaded' })
console.log('Entre no Facilist e feche a janela quando o catálogo aparecer.')
await new Promise((r) => ctx.on('close', r))
