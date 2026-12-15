export function webUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return null
  try {
    const u = new URL(value)
    return u.username || u.password ? null : u
  } catch { return null }
}

export function mediaUrl(value) {
  const url = webUrl(value)
  return url && /\.(m3u8|mp4)$/i.test(url.pathname) ? url.href : null
}

export const mediaKey = item => item.url || JSON.stringify([item.src, String(item.id)])

export function keepRecent(records, entry) {
  return [entry, ...records.filter(r => mediaKey(r) !== mediaKey(entry))].slice(0, 200)
}

export function resumeAt(lines, record, lineNumber, epNumber, first) {
  const pick = (value, fallback, total) => {
    const n = value === undefined ? fallback : Number(value) - 1
    return Number.isInteger(n) && n >= 0 && n < total ? n : 0
  }
  const line = pick(lineNumber, record?.line, lines.length)
  const { episodes } = lines[line]
  const count = episodes.length
  let ep = pick(epNumber, record?.ep, count)
  if (episodes[0].number !== undefined) {
    const number = epNumber !== undefined ? Number(epNumber) : record?.number ?? first
    ep = episodes.findIndex(item => item.number === number)
    if (ep < 0 && epNumber !== undefined) throw Error('该集尚未上线或已经下架')
    if (ep < 0) ep = Math.max(0, episodes.findIndex(item => item.number === first))
  }
  let start = 0
  if (record && record.line === line && (record.number !== undefined ? record.number === episodes[ep].number : record.ep === ep) && record.time > 0) {
    if (record.duration > 0 && record.duration - record.time <= 15) {
      if (ep + 1 < count) ep++
    } else start = record.time
  }
  return { line, ep, start }
}

export function durationText(seconds) {
  const n = Math.floor(seconds || 0)
  const two = value => String(value).padStart(2, '0')
  return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + two(Math.floor(n / 60) % 60) + ':' + two(n % 60)
}
