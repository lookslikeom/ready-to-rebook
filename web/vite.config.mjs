import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const browserDemo = process.env.REBOOK_BROWSER_DEMO === '1'
export default defineConfig({
  base: browserDemo ? './' : '/',
  resolve: { alias: { '#station-driver': fileURLToPath(new URL(
    browserDemo ? './src/browser-driver.js' : './src/http-driver.js', import.meta.url,
  )) } },
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.WEB_PORT ?? 5173),
    proxy: { '/api': `http://127.0.0.1:${process.env.PORT ?? 8787}` },
  },
})
