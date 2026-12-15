import { open } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createApi } from './server/api.mjs'

export { createApi }

const projectRoot = fileURLToPath(new URL('.', import.meta.url))
const pages = new Set(['', '/search', '/play', '/mini', '/history'])
const types = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.avif', 'image/avif'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
])

async function serveBuild(root, req, res) {
  const path = req.url.split('?', 1)[0]
  const relative = pages.has(path.replace(/\/$/, '')) ? 'index.html' : path.slice(1)
  const type = types.get(extname(relative).toLowerCase())
  if (!['GET', 'HEAD'].includes(req.method) || !path.startsWith('/') || !type ||
    !/^(?:assets\/(?:[\w-][\w.-]*\/)*)?[\w-][\w.-]*$/.test(relative)) {
    return res.writeHead(404).end()
  }

  const headers = {
    'Content-Type': type,
    'Cache-Control': relative.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  }
  let file
  try {
    file = await open(join(root, relative), 'r')
    const stat = await file.stat()
    if (!stat.isFile()) throw new Error('Expected a file')
    headers['Content-Length'] = stat.size
  } catch {
    await file?.close()
    return res.writeHead(404).end()
  }

  if (req.method === 'HEAD' || res.destroyed) {
    await file.close()
    if (!res.destroyed) res.writeHead(200, headers).end()
    return
  }
  const stream = file.createReadStream()
  res.once('close', () => stream.destroy())
  stream.once('error', () => res.destroy())
  res.writeHead(200, headers)
  stream.pipe(res)
}

export function createSite(root = projectRoot) {
  const api = createApi()
  const dist = join(root, 'dist')
  return createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (/^\/mini\/?(?:\?|$)/.test(req.url)) {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org")
    } else res.setHeader('X-Frame-Options', 'SAMEORIGIN')
    void api(req, res, () => serveBuild(dist, req, res))
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 5296)
  const server = createSite().listen(port, '127.0.0.1', () => {
    console.log(`果播已启动 http://127.0.0.1:${server.address().port}`)
  })
}
