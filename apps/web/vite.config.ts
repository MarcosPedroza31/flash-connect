import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'
import path from 'node:path'

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      workbox: { clientsClaim: true, skipWaiting: true, cleanupOutdatedCaches: true, importScripts: ['push-sw.js'] },
      includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png', 'push-sw.js'],
      manifest: {
        name: 'Flash Connect',
        short_name: 'Flash Connect',
        description: 'Central de gestão da Flashop',
        lang: 'pt-BR',
        theme_color: '#FF6900',
        background_color: '#F5F5F7',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
