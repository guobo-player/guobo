import { RequestError, catalog, detail, playback, coverPath } from './huangguo.mjs'
import { readFile } from 'node:fs/promises'

const mediaBase = 'http://127.0.0.1:8991/media/'
const clips = {
  horizontal: [
    { primary: 'horizontal.mp4', alternate: 'alternate.m3u8' },
    { primary: 'alternate.m3u8', alternate: 'horizontal.mp4' },
  ],
  vertical: [{ primary: 'vertical.mp4' }, { primary: 'vertical.mp4' }],
}

const library = [
  {
    id: 'harbor-lights', title: '港湾灯火', category: '纪录片', scope: 'general', year: 2025,
    description: '跟随守灯员记录港口从黎明到夜晚的变化。', format: 'horizontal',
  },
  {
    id: 'rooftop-garden', title: '屋顶的小花园', category: '生活', scope: 'general', year: 2026,
    description: '两位邻居在屋顶种下一季香草，再把收获分享给社区。', format: 'vertical',
  },
  {
    id: 'cloud-lab', title: '云朵实验室', category: '科普', scope: 'general', year: 2024,
    description: '用日常材料演示云滴汇聚和降雨。', format: 'horizontal',
  },
  {
    id: 'forest-post', title: '森林邮局', category: '冒险', scope: 'general', year: 2023,
    description: '送信员沿着林间旧路寻找一封延误多年的信的收件人。', format: 'vertical',
  },
  {
    id: 'night-market', title: '夜市散场后', category: '都市', scope: 'adult', year: 2025,
    description: '摊主们在一场暴雨后的清晨讨论街区市场的去留。', format: 'horizontal',
  },
  {
    id: 'paper-trail', title: '纸上的线索', category: '悬疑', scope: 'adult', year: 2026,
    description: '档案管理员循着一叠旧报纸寻找失踪的社区钟表。', format: 'vertical',
  },
  {
    id: 'late-shift', title: '城市末班车', category: '纪录片', scope: 'adult', year: 2024,
    description: '从末班车司机的视角记录城市深夜的公共交通。', format: 'horizontal',
  },
]

const methods = {
  '/api/catalog': ['GET'],
  '/api/detail': ['GET'],
  '/api/playback': ['POST'],
  '/api/searches': ['GET', 'POST', 'DELETE'],
}
const pageSize = 3

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }).end(JSON.stringify(data))
}

function text(value = '') {
  if (typeof value !== 'string' || value.length > 100 || /https?:\/\/|[\x00-\x1f\x7f]/i.test(value)) {
    throw new RequestError(400, '请输入有效的片名或题材')
  }
  return value.trim()
}

function number(value, max) {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max) {
    throw new RequestError(400, '编号或页码无效')
  }
  return Number(value)
}

async function jsonBody(req) {
  const type = req.headers['content-type']?.split(';', 1)[0].trim().toLowerCase()
  if (type !== 'application/json') throw new RequestError(415, '请提交 JSON')
  if (Number(req.headers['content-length']) > 2048) throw new RequestError(413, '请求体过长')
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 2048) throw new RequestError(413, '请求体过长')
    chunks.push(chunk)
  }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch {
    throw new RequestError(400, 'JSON 格式有误')
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new RequestError(400, '请求体应为 JSON 对象')
  }
  return body
}

function card(work) {
  const { id, title, category, scope, year } = work
  return { id, title, category, scope, year, src: 'demo', poster: '/demo/' + id + '.png', remark: '2 集 · 样例' }
}

export function createApi({ demo = process.env.GUOBO_DEMO === '1' } = {}) {
  return async function api(req, res, next) {
    const boundary = req.url.indexOf('?')
    const path = boundary < 0 ? req.url : req.url.slice(0, boundary)
    if (!path.startsWith('/api/')) return next()

    try {
      const origin = (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host
      const originHeader = req.headers.origin
      const site = req.headers['sec-fetch-site']
      if ((originHeader && originHeader !== origin) || (site && site !== 'same-origin' && site !== 'none')) {
        throw new RequestError(403, '请从果播页面打开')
      }

      if (path.startsWith('/api/cover/')) {
        if (!demo) {
          const poster = path.slice('/api/cover'.length)
          if (req.method !== 'GET' || !coverPath.test(poster)) throw new RequestError(404, '封面不存在')
          return res.writeHead(302, {
            Location: 'https://play.hggo.tv' + poster + '?w=320', 'Cache-Control': 'private, no-store',
          }).end()
        }
        const work = library.find(item => '/api/cover/demo/' + item.id + '.png' === path)
        if (req.method !== 'GET' || !work) throw new RequestError(404, '封面不存在')
        const image = await readFile(new URL('./covers/' + work.id + '.png', import.meta.url))
        return res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' }).end(image)
      }

      const allowed = methods[path]
      if (!allowed) throw new RequestError(404, '接口不存在')
      if (!allowed.includes(req.method)) {
        res.setHeader('Allow', allowed.join(', '))
        throw new RequestError(405, '不支持的请求方式')
      }

      if (path === '/api/searches') {
        if (req.method !== 'GET') {
          const { keyword } = await jsonBody(req)
          if ((req.method === 'POST' || keyword !== undefined) && !text(keyword)) {
            throw new RequestError(400, '请输入有效的片名或题材')
          }
        }
        return sendJson(res, 200, { recent: [], signedIn: false, demo })
      }

      const params = new URLSearchParams(boundary < 0 ? '' : req.url.slice(boundary + 1))
      const scope = params.get('scope') || 'general'
      if (scope !== 'general' && scope !== 'adult') throw new RequestError(400, '分区无效')

      if (path === '/api/catalog') {
        const page = number(params.get('page') || '1', 100000)
        const keyword = text(params.get('q') ?? '')
        const genre = text(params.get('genre') ?? '')
        if (!demo) {
          const sort = params.get('sort') === 'recent' ? 'recent' : ''
          return sendJson(res, 200, await catalog({ page, scope, genre, q: keyword, sort }))
        }
        const query = keyword.toLowerCase()
        const results = library.filter(work => work.scope === scope &&
          (work.id === query || [work.title, work.category].some(value => value.toLowerCase().includes(query))))
        const genres = [...new Set(results.map(work => work.category))]
        const filtered = results.filter(work => !genre || work.category === genre)
        if (params.get('sort') === 'recent') filtered.sort((a, b) => b.year - a.year)
        const offset = (page - 1) * pageSize
        return sendJson(res, 200, {
          items: filtered.slice(offset, offset + pageSize).map(card),
          page, total: filtered.length, pages: Math.ceil(filtered.length / pageSize), genres,
        })
      }

      const id = params.get('id')
      if (!/^[a-z0-9][a-z0-9_-]{0,99}$/i.test(id ?? '')) throw new RequestError(400, '作品编号无效')
      if (!demo) {
        if (path === '/api/detail') return sendJson(res, 200, await detail(id, scope))
        const episode = number(params.get('number'), 9999)
        const line = number(params.get('line') || '1', 100)
        const { backup = false } = await jsonBody(req)
        if (typeof backup !== 'boolean') throw new RequestError(400, '线路参数无效')
        return sendJson(res, 200, await playback(await detail(id, scope), episode, line, backup))
      }
      const work = library.find(item => item.scope === scope && item.id === id)
      if (!work) throw new RequestError(404, '该分区暂无此作品')
      const episodes = clips[work.format]

      if (path === '/api/detail') {
        return sendJson(res, 200, {
          ...card(work), description: work.description, first: 1,
          lines: [{
            name: '本地样例',
            episodes: episodes.map((_, index) => ({ number: index + 1, name: '第 ' + (index + 1) + ' 集' })),
          }],
        })
      }

      const episode = episodes[number(params.get('number'), 9999) - 1]
      const line = number(params.get('line') || '1', 2)
      if (!episode || line !== 1) throw new RequestError(404, '本集或线路未上线')
      const { backup = false } = await jsonBody(req)
      if (typeof backup !== 'boolean') throw new RequestError(400, '线路参数无效')
      const clip = backup ? episode.alternate : episode.primary
      if (!clip) throw new RequestError(404, '本集暂无备用线路')
      return sendJson(res, 200, { url: mediaBase + clip, hasBackup: Boolean(episode.alternate) })
    } catch (error) {
      if (res.destroyed || res.headersSent) return
      if (error instanceof RequestError) return sendJson(res, error.status, { error: error.message })
      return sendJson(res, 500, { error: '剧库暂时不可用' })
    }
  }
}
