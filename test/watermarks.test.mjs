import assert from 'node:assert/strict'
import { test } from 'node:test'
import { brandOpacity, findFruitMarks, softenFruitMarks } from '../src/watermarks.js'
import { findCornerMarks } from '../src/corner-marks.js'

test('频道角标检测排除全白、全黄和空画面', () => {
  const pixels = new Uint8ClampedArray(320 * 180 * 4).fill(255)
  assert.deepEqual(findCornerMarks(pixels, 320, 180), [])
  for (let i = 0; i < pixels.length; i += 4) pixels.set([255, 210, 0], i)
  assert.deepEqual(findCornerMarks(pixels, 320, 180), [])
  assert.deepEqual(findCornerMarks(null, 320, 180), [])
  assert.deepEqual(findFruitMarks(pixels), [])
  for (let i = 0; i < pixels.length; i += 4) pixels[i + 1] = (i / 4) % 320 < 160 ? 20 : 230
  assert.deepEqual(findFruitMarks(pixels), [])
})

// A two-color stencil of the short-domain badge. No frame, media URL or episode data.
const stencil = [
  '......YYYYYY',
  '.....YYYYYYYYY.YYYY............................................................Y',
  '....Y..YYYYYYYYYYYYY............YY.YY......YYYYYYY....W...WWWWWW..WWWWWW...W...Y..Y',
  '...YWYYYYYYYYYYYYYYYY.........YYYYYYYY....YY..Y..YY...WWW.........W...WW.W.W..YYY',
  '..YY.YYYYYYYYYYYYYYYYY.........YYY.YY.....YYYYYYYY...WWWW..WWWW...WWWWWWWW.W',
  '.YYYYYYYYYYYYYYYYYYYYY.......YYYYYYYYYY...Y..YY..Y.....W..WW.WW...W.WW..WWWW',
  '.YYYYYYYYWWWYYYYYYYYYY........YYYYYYY.....YYYYYYYY....WW..W...W..WW.WWW.W.WW',
  '.YYYYYYYYWWWWWYYYYYYYYY.......YYYYY.YY.......YY......WWWW.WWWWW..WW.WWW.W.W',
  '.YYYYYYYYWWWWWW.YYYYYYY......YYYYYYYYY...YYYYYYYYYY...WW..W..W...W..W...W.W',
  '.YYYYYYYYWWWWWWWYYYYYYY......YY.YYY.YY.....YYYYY......WW..W..W...WWWWWW.W.W',
  '.YYYYYYYYWWWWWW.YYYYYYY......YYYYYYYY.....YY.Y.YY....W....W..W..WWW...W...W',
  '.YYYYYYYYWWWWWYYYYYYYYY......YYY...YY...YY...Y..YY..WW...WWWWW..W.WWWWW..WW',
  '.YYYYYYYYWWWYYYYYYYYYY......YY.......Y.......Y...........WWWWW....WW.W..WW',
  '.YYYYYYYY..YYYYYYYYYYY',
  '..YYYYYYYYYYYYYYYYYYYY',
  '..YYYYYYYYYYYYYYYYYYY...............W............W...Y',
  '...YYYYYYYYYYYYYYYYY...............WWWW.WWW.WWW..W..YY....WWW..WW..WWWWW',
  '....YYYYYYYYYYYYYYY................WWWWWWWW.WWW.WW.Y.Y...WW.W.WWWW.WWWWWW',
  '.....YYYYYYYYYYYYY.................W.WWWWWWWWWW.WWYYYY...WW...W.WWWW.W.W',
  '.......YYYYYYYYYY..................W.W..WWWWWWW.W...Y..W.WWWW.WWW.WWWW.W',
  '.......................................WWWW',
  '.......................................WW',
]

function stamp(pixels, width, x, y, scale = 1, faint = false) {
  for (const [row, line] of stencil.entries()) {
    for (let column = 0; column < line.length; column++) {
      if (line[column] === '.') continue
      const color = faint ? [75, 75, 75] : line[column] === 'Y' ? [250, 202, 0] : [245, 245, 245]
      const start = (y + (row + 6) * scale) * width + x + column * scale
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) pixels.set(color, (start + dy * width + dx) * 4)
      }
    }
  }
}

test('短域名随画面换边，横竖屏、居中放大及多个位置无需片名和时间表', () => {
  const pixels = new Uint8ClampedArray(320 * 180 * 4)
  for (const width of [320, 180]) {
    for (const x of [2, width - 84]) {
      pixels.fill(0)
      stamp(pixels, width, x, 1)
      const found = findFruitMarks(pixels, [], width)
      assert.equal(found.length, 1)
      const [mark] = found
      assert.ok(mark.x * width < x + 33 && (mark.x + mark.w) * width > x + 73)
      assert.ok((mark.y + mark.h) * (pixels.length / 4 / width) >= 28)
    }
  }
  pixels.fill(0)
  stamp(pixels, 320, 3, 1)
  stamp(pixels, 320, 78, 60, 2)
  stamp(pixels, 320, 23, 110, 1, true)
  const marks = findFruitMarks(pixels, findCornerMarks(pixels, 320, 180))
  assert.equal(marks.length, 3)
  assert.ok(marks.some(m => m.type === 'large-logo' && m.x < .27 && m.x + m.w > .7))
  assert.ok(marks.some(m => m.type === 'floating' && m.y > .5))
  pixels.fill(0)
  stamp(pixels, 320, 236, 1, 1, true)
  stamp(pixels, 320, 50, 90, 1, true)
  assert.equal(findFruitMarks(pixels).length, 2)
  assert.deepEqual(findFruitMarks(pixels.fill(0)), [])
})

test('放大标在深色网罩上不扩散黄色，上方灯光保持透明，切换到小标不残留', () => {
  const pixels = new Uint8ClampedArray(320 * 180 * 4)
  const at = (x, y) => (y * 320 + x) * 4
  for (let i = 0; i < pixels.length; i += 4) pixels.set([24, 26, 28, 255], i)
  pixels.set([255, 255, 240, 255], at(176, 58))
  stamp(pixels, 320, 82, 61, 2)
  const marks = findFruitMarks(pixels)
  assert.equal(marks.length, 1)
  assert.equal(softenFruitMarks(pixels, 320, marks), true)
  assert.equal(pixels[at(176, 58) + 3], 0)
  for (const [x, y] of [[92, 89], [150, 82], [160, 109]]) {
    const i = at(x, y)
    assert.deepEqual([...pixels.subarray(i, i + 4)], [24, 26, 28, 255])
  }
  stamp(pixels.fill(0), 320, 140, 78)
  assert.equal(softenFruitMarks(pixels, 320, findFruitMarks(pixels)), true)
  assert.equal(pixels[at(92, 89) + 3], 0)
  assert.equal(pixels[at(150, 92) + 3], 255)
})

test('固定和浮动水印只在图标、名称和网址处柔化，留白处仍然透明', () => {
  const p = new Uint8ClampedArray(320 * 180 * 4)
  const alpha = (x, y) => p[(y * 320 + x) * 4 + 3]
  stamp(p, 320, 234, 1)
  stamp(p, 320, 65, 89, 1, true)
  const corner = { x: 230 / 320, y: 0, w: 90 / 320, h: 30 / 180 }
  const marks = findFruitMarks(p, [corner])
  assert.equal(marks.length, 2)
  assert.ok(softenFruitMarks(p, 320, marks))
  for (const [x, y] of [[234, 1], [65, 89]]) {
    assert.equal(alpha(x + 10, y + 14), 255)
    assert.equal(alpha(x + 34, y + 11), 255)
    assert.equal(alpha(x + 57, y + 23), 255)
    assert.equal(alpha(x + 55, y + 1), 0)
    assert.equal(alpha(x + 55, y + 31), 0)
    assert.equal(alpha(x - 4, y + 14), 0)
  }
})

test('移动标随原标深浅变化，经过画面顶部时保持淡色', () => {
  const pixels = new Uint8ClampedArray(320 * 180 * 4)
  function opacityAt(y, brightness) {
    stamp(pixels.fill(0), 320, 30, y, 1, true)
    for (let i = 0; i < pixels.length; i++) {
      if (pixels[i] === 75) pixels[i] = brightness
    }
    const [mark] = findFruitMarks(pixels)
    assert.equal(mark.type, 'floating')
    return brandOpacity(mark)
  }
  const faint = opacityAt(75, 45)
  assert.ok(faint >= .06 && faint < opacityAt(75, 75))
  assert.equal(opacityAt(1, 45), faint)
  assert.equal(opacityAt(75, 110), .15)
  assert.equal(brandOpacity({ type: 'floating' }), .11)
  assert.equal(brandOpacity({ type: 'large-logo', icon: true }), .22)
  assert.equal(brandOpacity({ x: 0, y: 0 }), .5)
  assert.equal(brandOpacity({ type: 'fruit-logo', x: .71, y: .01, w: .28, h: .18 }), .5)
  assert.equal(brandOpacity({ type: 'print', x: 0, y: 0 }), .65)
  assert.equal(brandOpacity({ type: 'fruit-logo', x: .4, y: .45, w: .2, h: .1 }), .85)
})

test('竖屏金色亮纹穿过半透明标识时仍能覆盖图标、名称和网址', () => {
  const pixels = new Uint8ClampedArray(180 * 320 * 4)
  function streaks() {
    for (let i = 0; i < pixels.length; i += 4) {
      if ((i / 4 % 180 + 3) % 12 >= 3) continue
      pixels[i] += 170
      pixels[i + 1] += 130
      pixels[i + 2] += 30
    }
  }
  streaks()
  assert.deepEqual(findFruitMarks(pixels, [], 180), [])
  stamp(pixels.fill(0), 180, 80, 94, 1, true)
  streaks()
  const found = findFruitMarks(pixels, [], 180)
  assert.equal(found.length, 1)
  const [mark] = found
  assert.equal(mark.type, 'floating')
  assert.ok(brandOpacity(mark) >= .06 && brandOpacity(mark) <= .15)
  assert.ok(mark.x * 180 <= 80 && (mark.x + mark.w) * 180 >= 163)
  assert.ok(mark.y * 320 <= 94 && (mark.y + mark.h) * 320 >= 121)
})

test('左侧被裁切的标和门上的小标可以同时识别，角标下有第二行域名时覆盖到底', () => {
  const sample = new Uint8ClampedArray(90 * 30 * 4)
  stamp(sample, 90, 0, 0)
  const pixels = new Uint8ClampedArray(320 * 180 * 4)
  for (const [left, scale] of [[-8, 1.09], [138, .67]]) {
    for (let y = 0; y < Math.floor(30 * scale); y++) {
      for (let x = Math.max(0, -left); x < Math.floor(90 * scale); x++) {
        const i = 4 * (Math.round(y / scale) * 90 + Math.round(x / scale))
        pixels.set(sample.subarray(i, i + 4), 4 * ((y + 84) * 320 + x + left))
      }
    }
  }
  const corner = { x: 231 / 320, y: 0, w: 89 / 320, h: 30 / 180 }
  const marks = findFruitMarks(pixels, [corner])
  assert.equal(marks.length, 3)
  assert.equal(marks[0].h, corner.h + 3 / 180)
  assert.ok(marks.some(m => m.x === 0 && m.w > .25))
  assert.ok(marks.some(m => m.x * 320 <= 138 && (m.x + m.w) * 320 >= 192 && m.w < .2))
  for (let x = 238; x < 309; x++) {
    if (x >= 253 && x < 257) continue
    const gold = x < 253 || (x >= 287 && x < 294)
    pixels.set(gold ? [250, 204, 25] : [240, 240, 240], (35 * 320 + x) * 4)
  }
  const extended = findFruitMarks(pixels, [corner])
  assert.ok(extended[0].h * 180 >= 40)
  softenFruitMarks(pixels, 320, extended)
  assert.equal(pixels[(35 * 320 + 284) * 4 + 3], 255)
  assert.equal(pixels[(40 * 320 + 284) * 4 + 3], 0)
})
