import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const API_PORT = Number(process.env.API_PORT ?? 8787)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src/client'),
      '@shared': path.resolve(import.meta.dirname, 'src/shared'),
    },
  },
  build: {
    outDir: 'dist/client',
    // Local/desktop app: one bundle is fine, nothing is fetched over a network.
    chunkSizeWarningLimit: 2000,
  },
  server: {
    // In dev the API runs as a separate process; forward /api calls to it.
    proxy: {
      '/api': `http://127.0.0.1:${API_PORT}`,
    },
  },
})
