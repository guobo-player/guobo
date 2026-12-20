import { mediaUrl } from '../src/media.js'

export class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const base = 'https://hggo.tv/huangguo/api/'
const workId = /^(?:[1-9]\d{0,12}|video-[1-9]\d{0,7}|original-[a-z0-9][a-z0-9-]{0,79}|xjai9-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/
export const coverPath = /^\/(?:channel|catalog|curated|original)-covers\/[A-Za-z0-9-]+(?:\/(?:poster|episodeCover|horizontalCover))?$/
const labels = { preview: '首集试看', trailer: '预告', opening_clip: '片头', short_film: '短片' }

// Guest requests have a fixed destination. Never relay browser credentials or purchase flags.
async function request(path, query, body) {
  const url = new URL(path, base)
  if (query) url.search = new URLSearchParams(query)
  const response = await fetch(url, {
    redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(25000),
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  })
  const data = await response.json()
  if (!response.ok) throw new RequestError(response.status, data.error || '剧库请求失败，请稍后重试')
  return data
}

function numbers(row) {
  return (row.numbers ?? Array.from({ length: Math.min(9999, row.count || 0) }, (_, i) => i + 1))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 9999)
}

function card(row, scope) {
  const id = String(row.id)
  if (!workId.test(id) || row.catalogOnly || !row.title) return
  const available = numbers(row)
  if (!available.length) return
  const type = row.types?.length === 1 ? row.types[0] : ''
  const poster = [row.poster, row.episodeCover, row.horizontalCover].find(url => coverPath.test(url)) ||
    (scope === 'adult' && row.source === 'public' && /^\d+$/.test(id) && ['preview', 'trailer'].includes(type)
      ? '/catalog-covers/' + id : '')
  return {
    id, scope, src: 'huangguo', title: row.title, poster, category: row.tags?.slice(0, 3).join(' · ') || '',
    remark: row.badge || labels[type] || (row.complete ? '全' : '已上线') + available.length + '集',
  }
}

export async function catalog(params) {
  const data = await request('catalog', { ...params, limit: 24 })
  const items = data.items.map(row => card(row, params.scope)).filter(Boolean)
  return { items, page: params.page, total: data.total, pages: Math.ceil(data.total / 24), genres: data.genres || [] }
}

export async function detail(id, scope) {
  if (!workId.test(id)) throw new RequestError(400, '作品编号无效')
  const { items } = await request('catalog', { ids: id, scope })
  const row = items.find(item => String(item.id) === id)
  const work = row && card(row, scope)
  if (!work) throw new RequestError(404, '该分区暂无可播分集')
  const episodes = numbers(row).map(number => {
    const label = labels[row.kinds?.[number] || row.types?.[0]]
    return { number, name: '第' + number + '集' + (label ? ' · ' + label : '') }
  })
  const first = episodes.find(ep => row.kinds?.[ep.number] === 'episode') || episodes[0]
  const key = row.curated ? 'curated-' + id : row.kind === 'video' || !/^\d+$/.test(id) ? id : 'public-' + id
  const lines = id === '4711'
    ? [{ key: '4711', name: '线路一', episodes }, { key: '3088', name: '线路二', episodes }]
    : [{ key, name: '主线路', episodes }]
  for (const extra of row.firstSources || []) {
    if (/^(?:public-[1-9]\d{0,12}|original-[a-z0-9-]{1,80}|video-[1-9]\d{0,7})$/.test(extra.key)) {
      lines.push({ key: extra.key, name: extra.label, firstOnly: true, episodes })
    }
  }
  return { ...work, first: first.number, lines }
}

export async function playback(work, number, line, backup) {
  let selected = work.lines[line - 1]
  if (!selected?.episodes.some(ep => ep.number === number)) throw new RequestError(404, '本集或线路未上线')
  if (selected.firstOnly && number !== 1) selected = work.lines[0]
  const data = await request('playback/' + selected.key + '/' + number, null, { allowCharge: false, backup })
  const url = mediaUrl(data.url)
  if (data.previewOnly || !url?.startsWith('https://') || (data.expiresAt != null && data.expiresAt <= Date.now())) {
    throw new RequestError(502, '本集暂无可播地址')
  }
  return { url, hasBackup: data.hasBackup === true }
}
