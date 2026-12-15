// Run with: node tools/fixture.mjs (requires ffmpeg on PATH).
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const origin = 'http://127.0.0.1:8991'

function generateMedia(directory) {
  const ffmpeg = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], {
    cwd: directory,
    stdio: 'inherit',
  })
  for (const [file, size, duration] of [
    ['horizontal.mp4', '640x360', '56'],
    ['vertical.mp4', '360x640', '60'],
  ]) {
    ffmpeg('-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=24`, '-t', duration, '-an',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-g', '96', '-movflags', '+faststart', file)
  }
  ffmpeg('-i', 'horizontal.mp4', '-vf', 'hue=h=75', '-an',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24', '-g', '96',
    '-hls_time', '4', '-hls_playlist_type', 'vod', '-hls_segment_filename', 'alternate-%03d.ts',
    'alternate.m3u8')
}

async function serveMedia(req, res, directory, name, extension) {
  const types = { mp4: 'video/mp4', m3u8: 'application/vnd.apple.mpegurl', ts: 'video/mp2t' }
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range')
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Range',
    })
    res.end()
    return
  }
  const file = join(directory, name)
  const { size } = await stat(file)
  const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  const start = range?.[1] ? Number(range[1]) : range?.[2] ? Math.max(0, size - Number(range[2])) : 0
  const end = range?.[1] && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1
  res.setHeader('Accept-Ranges', 'bytes')
  if (req.headers.range && (!range || (!range[1] && !range[2]) || start > end)) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` })
    res.end()
    return
  }
  res.setHeader('Content-Type', types[extension])
  res.setHeader('Content-Length', end - start + 1)
  if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  res.writeHead(range ? 206 : 200)
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(file, { start, end })
  stream.on('error', (error) => res.destroy(error))
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

const directory = await mkdtemp(join(tmpdir(), 'kuaibo-fixture-'))
const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, origin)
    const media = pathname.match(/^\/media\/((?:horizontal|vertical)\.mp4|alternate\.m3u8|alternate-\d{3}\.ts)$/)
    if (media && ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      await serveMedia(req, res, directory, media[1], media[1].split('.').at(-1))
      return
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      if (!res.headersSent) res.writeHead(500)
      res.end()
      console.error(error)
      return
    }
  }
  res.writeHead(404)
  res.end()
})

try {
  generateMedia(directory)
  server.listen(8991, '127.0.0.1')
  await once(server, 'listening')
} catch (error) {
  await rm(directory, { recursive: true, force: true })
  throw error
}
console.log('本机测试视频已就绪', origin + '/media/horizontal.mp4', origin + '/media/alternate.m3u8')
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => rm(directory, { recursive: true, force: true }))
  })
}
