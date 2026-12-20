import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { createApi } from '../server/api.mjs'

async function site(t, demo = true) {
  const api = createApi({ demo })
  const server = createServer((req, res) => api(req, res, () => res.writeHead(204).end()))
  server.listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return (path, options) => fetch(origin + path, options)
}

function request(method, data, headers = {}) {
  return {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(data),
  }
}

async function json(response) {
  const result = await response
  assert.equal(result.status, 200)
  assert.match(result.headers.get('cache-control'), /no-store/)
  return result.json()
}

test('catalog supports scopes, search, genre, recent order and pagination', async t => {
  const get = await site(t)
  const first = await json(get('/api/catalog'))
  assert.deepEqual([first.page, first.total, first.pages], [1, 4, 2])
  assert.deepEqual(first.genres, ['纪录片', '生活', '科普', '冒险'])
  assert.equal(first.items.length, 3)
  const second = await json(get('/api/catalog?page=2'))
  assert.deepEqual(second.items.map(work => work.title), ['森林邮局'])
  const third = await json(get('/api/catalog?page=3'))
  assert.equal(third.page, 3)
  assert.deepEqual(third.items, [])

  const latest = await json(get('/api/catalog?sort=recent'))
  assert.equal(latest.items[0].title, '屋顶的小花园')
  const adult = await json(get('/api/catalog?scope=adult'))
  assert.equal(adult.total, 3)
  assert.ok(adult.items.every(work => work.scope === 'adult'))
  assert.ok(first.items.every(work => work.scope === 'general'))

  const titleMatch = await json(get('/api/catalog?' + new URLSearchParams({ q: '  灯火  ', genre: '纪录片' })))
  assert.equal(titleMatch.total, 1)
  assert.equal(titleMatch.items[0].id, first.items[0].id)
  const genreMatch = await json(get('/api/catalog?' + new URLSearchParams({ scope: 'adult', q: '纪录片' })))
  assert.deepEqual(genreMatch.items.map(work => work.title), ['城市末班车'])
  const idMatch = await json(get('/api/catalog?scope=adult&q=paper-trail'))
  assert.deepEqual(idMatch.items.map(work => work.id), ['paper-trail'])
  assert.equal((await json(get('/api/catalog?q=paper-trail'))).total, 0)
  assert.equal((await json(get('/api/catalog?scope=adult&q=paper'))).total, 0)
  const noMatch = await json(get('/api/catalog?q=zzzz'))
  assert.deepEqual([noMatch.total, noMatch.pages, noMatch.items], [0, 0, []])
})

test('detail, covers and playback use only the local demonstration fixtures', async t => {
  const get = await site(t)
  const id = 'harbor-lights'
  const detail = await json(get('/api/detail?id=' + id))
  assert.equal(detail.id, id)
  assert.equal(detail.src, 'demo')
  assert.equal(detail.scope, 'general')
  assert.equal(detail.first, 1)
  assert.deepEqual(detail.lines[0].episodes.map(ep => ep.number), [1, 2])
  const cover = await get('/api/cover' + detail.poster)
  assert.equal(cover.status, 200)
  assert.equal(cover.headers.get('content-type'), 'image/png')
  assert.equal(Buffer.from(await cover.arrayBuffer()).toString('ascii', 1, 4), 'PNG')

  const origin = 'http://127.0.0.1:8991/media/'
  const watch = (work, episode, backup = false) => json(get(
    '/api/playback?id=' + work + '&scope=general&number=' + episode + '&line=1',
    request('POST', { backup }),
  ))
  assert.deepEqual(await watch(id, 1), { url: origin + 'horizontal.mp4', hasBackup: true })
  assert.deepEqual(await watch(id, 2), { url: origin + 'alternate.m3u8', hasBackup: true })
  assert.deepEqual(await watch(id, 1, true), { url: origin + 'alternate.m3u8', hasBackup: true })
  assert.deepEqual(await watch('rooftop-garden', 1), { url: origin + 'vertical.mp4', hasBackup: false })
})

test('search history is always empty and sets no cookies', async t => {
  const get = await site(t)
  const headers = { cookie: 'demo_cookie=example' }
  for (const options of [
    { headers }, request('POST', { keyword: '城市' }, headers),
    request('DELETE', { keyword: '城市' }, headers), request('DELETE', {}, headers), { headers },
  ]) {
    const result = await get('/api/searches', options)
    assert.equal(result.headers.get('set-cookie'), null)
    assert.deepEqual(await json(result), { recent: [], signedIn: false, demo: true })
  }
})

test('invalid methods, input, scopes, requests and absent resources return errors', async t => {
  const get = await site(t)
  for (const [path, status, options] of [
    ['/browse', 204],
    ['/api/unknown', 404],
    ['/api/catalog', 403, { headers: { origin: 'https://example.invalid' } }],
    ['/api/catalog?scope=unknown', 400],
    ['/api/catalog?page=0', 400],
    ['/api/catalog?page=1.5', 400],
    ['/api/catalog?page=100001', 400],
    ['/api/catalog?q=https%3A%2F%2Fexample.invalid', 400],
    ['/api/catalog?genre=%00', 400],
    ['/api/detail', 400],
    ['/api/detail?id=unknown', 404],
    ['/api/detail?id=harbor-lights&scope=adult', 404],
    ['/api/cover/demo/unknown.png', 404],
    ['/api/playback?id=harbor-lights', 405],
    ['/api/playback?id=harbor-lights', 400, request('POST', {})],
    ['/api/playback?id=harbor-lights&number=3', 404, request('POST', {})],
    ['/api/playback?id=harbor-lights&number=1&line=2', 404, request('POST', {})],
    ['/api/playback?id=harbor-lights&number=1', 400, request('POST', { backup: 'true' })],
    ['/api/playback?id=rooftop-garden&number=1', 404, request('POST', { backup: true })],
    ['/api/searches', 405, { method: 'PUT' }],
    ['/api/searches', 415, { method: 'POST', body: '{}' }],
    ['/api/searches', 400, request('POST', [])],
    ['/api/searches', 400, request('POST', {})],
    ['/api/searches', 400, request('POST', { keyword: 'https://example.invalid' })],
    ['/api/searches', 413, request('POST', { keyword: 'a'.repeat(2050) })],
  ]) {
    const result = await get(path, options)
    assert.equal(result.status, status, path)
    if (status >= 400) assert.equal(typeof (await result.json()).error, 'string')
  }
})

test('live catalog uses the guest endpoints and only switches first-episode sources for episode one', async t => {
  const get = await site(t, false)
  const originFetch = globalThis.fetch
  const row = {
    id: 'video-23', title: '春雨', kind: 'video', numbers: [1, 3], tags: ['都市'],
    poster: '/channel-covers/video-23', firstSources: [{ key: 'original-8', label: '首集版' }],
  }
  let media = { url: 'https://example.com/sample.m3u8', hasBackup: false }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (typeof url === 'string') return originFetch(url, options)
    calls.push([url, options])
    if (url.pathname.endsWith('/catalog')) return Response.json({
      items: [row, { ...row, id: 6, catalogOnly: true }], total: 25, genres: ['都市'],
    })
    return Response.json(media)
  })
  const shelf = await json(get('/api/catalog?q=春雨&scope=adult&sort=recent'))
  assert.equal(shelf.pages, 2)
  assert.deepEqual(shelf.items.map(item => item.id), [row.id])
  assert.equal(calls[0][0].searchParams.get('sort'), 'recent')
  const cover = await get('/api/cover' + shelf.items[0].poster, { redirect: 'manual' })
  assert.equal(cover.headers.get('location'), 'https://play.hggo.tv/channel-covers/video-23?w=320')
  assert.equal((await get('/api/cover/evil')).status, 404)
  const work = await json(get('/api/detail?id=video-23&scope=adult'))
  assert.deepEqual(work.lines[0].episodes.map(ep => ep.number), [1, 3])
  const play = n => get('/api/playback?id=video-23&scope=adult&number=' + n + '&line=2',
    request('POST', { backup: false, allowCharge: true }, { Cookie: 'fake=sample' }))
  assert.equal((await json(play(1))).url, media.url)
  assert.equal(calls.at(-1)[0].pathname, '/huangguo/api/playback/original-8/1')
  assert.deepEqual(JSON.parse(calls.at(-1)[1].body), { allowCharge: false, backup: false })
  assert.equal((await play(2)).status, 404)
  assert.equal((await play(3)).status, 200)
  assert.equal(calls.at(-1)[0].pathname, '/huangguo/api/playback/video-23/3')
  for (const [url, options] of calls) {
    assert.equal(url.origin, 'https://hggo.tv')
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.equal(new Headers(options.headers).has('cookie'), false)
  }
  for (const failure of [{ previewOnly: true }, { expiresAt: 1 }, { url: 'file:///not-media' }]) {
    media = { ...media, ...failure }
    assert.equal((await play(1)).status, 502)
  }
})
