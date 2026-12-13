import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ mode }) => ({
  server: {
    host: true,
    port: 5173,
  },
  plugins: [
    react(),
    VitePWA({
      disabled: mode === 'development',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'icons/*.png'],
      manifest: {
        name: 'ELTA Projects Tracker',
        short_name: 'ELTA Projects Tracker',
        description: 'Workforce tracking for construction sites',
        theme_color: '#FCFCFE',
        background_color: '#FCFCFE',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: '/logo.jfif', sizes: '192x192', type: 'image/jpeg' },
          { src: '/logo.jfif', sizes: '512x512', type: 'image/jpeg' },
          { src: '/logo.jfif', sizes: '512x512', type: 'image/jpeg', purpose: 'any maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/qfppskixggnkumdpgpgu\.supabase\.co\/.*/i,
            handler: 'NetworkFirst',
            options: { cacheName: 'supabase-cache', networkTimeoutSeconds: 10 }
          }
        ]
      }
    })
  ]
}))
