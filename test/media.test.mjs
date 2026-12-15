import test from 'node:test'
import assert from 'node:assert/strict'
import { keepRecent, mediaUrl, resumeAt, durationText } from '../src/media.js'

test('仅把直接视频路径作为媒体，查询参数和大小写不影响判断', () => {
  const url = 'https://video.example/media.M3U8?v=2#clip'
  assert.equal(mediaUrl(url), url)
  assert.equal(mediaUrl('http://video.example/片名.mp4'), 'http://video.example/%E7%89%87%E5%90%8D.mp4')
  for (const value of [null, [], 'ftp://a/v.mp4', 'https://a/?title=v.mp4', 'https://a/video.mp4/', 'https://user@a/v.mp4']) {
    assert.equal(mediaUrl(value), null)
  }
})

const lines = [{ episodes: [{}, {}, {}] }, { episodes: [{}] }]
const saved = { line: 0, ep: 1, time: 44, duration: 60 }
test('续播以片源及影片为单位，指定的集数优先，越界退回第一集', () => {
  assert.deepEqual(resumeAt(lines, saved), { line: 0, ep: 1, start: 44 })
  assert.deepEqual(resumeAt(lines, saved, '1', '3'), { line: 0, ep: 2, start: 0 })
  assert.deepEqual(resumeAt(lines, saved, '2', '2'), { line: 1, ep: 0, start: 0 })
  assert.deepEqual(resumeAt(lines, null, '99', '-2'), { line: 0, ep: 0, start: 0 })
  assert.equal(durationText(3663.4), '1:01:03')
})
test('剩余 15 秒含边界时跳到下一集，最后一集重新开始，未知总时长保留进度', () => {
  assert.deepEqual(resumeAt(lines, { ...saved, time: 45 }), { line: 0, ep: 2, start: 0 })
  assert.deepEqual(resumeAt(lines, { ...saved, time: 59, ep: 2 }), { line: 0, ep: 2, start: 0 })
  assert.equal(resumeAt(lines, { ...saved, duration: 0 }).start, 44)
})
test('观看历史按来源和编号或完整直链去重，新记录排最前，超过 200 条淘汰最旧项', () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ src: 'a', id: i }))
  const updated = keepRecent(items, { src: 'a', id: '7', time: 45 })
  assert.equal(updated[0].time, 45)
  assert.equal(updated.at(-1).id, 199)
  const more = keepRecent(updated, { src: 'b', id: 7 })
  assert.equal(more.length, 200)
  assert.equal(more.at(-1).id, 198)
  const link = { url: 'https://video.example/v.mp4' }
  assert.equal(keepRecent([link], { ...link, time: 20 }).length, 1)
})

test('按实际集号恢复跳集片单，明确指定已下架集时提示', () => {
  const catalog = [{ episodes: [{ number: 2 }, { number: 5 }] }]
  assert.deepEqual(resumeAt(catalog, { ...saved, number: 5 }), { line: 0, ep: 1, start: 44 })
  assert.deepEqual(resumeAt(catalog, null, '1', '2'), { line: 0, ep: 0, start: 0 })
  assert.throws(() => resumeAt(catalog, null, '1', '3'), /下架/)
})
