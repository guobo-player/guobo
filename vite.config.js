import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createApi } from './server.mjs'

// Optional local service with the same API as the bundled sample catalog.
const port = Number(process.env.KUAIBO_API_PORT || 0)
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid KUAIBO_API_PORT')
const proxy = port ? {
  '^/api/(catalog|detail|playback|searches|cover)(?:[/?]|$)': {
    target: 'http://127.0.0.1:' + port,
    changeOrigin: false,
  },
} : undefined

function mount(server) {
  if (proxy) return
  const api = createApi()
  const prefix = server.config.base.replace(/\/$/, '')
  server.middlewares.use((req, res, next) => {
    const original = req.url
    if (!original.startsWith(prefix + '/api/')) return next()
    req.url = original.slice(prefix.length)
    return api(req, res, () => {
      req.url = original
      next()
    })
  })
}

export default defineConfig({
  server: {
    proxy,
    host: '127.0.0.1',
    cors: false,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.data/**', '**/*.sqlite*'] },
  },
  preview: { host: '127.0.0.1', cors: false, proxy },
  plugins: [
    vue(),
    {
      name: 'catalog-api',
      configureServer(server) { mount(server) },
      configurePreviewServer(server) { mount(server) },
    },
  ],
})
