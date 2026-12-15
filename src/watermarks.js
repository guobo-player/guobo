// Horizontal edges shared by the reported translucent logo and the known 320×180
// sample. Each offset is relative to the logo origin, with sign indicating contrast.
const logoEdges = [
  -5781, 4851, -5169, -7058, 5163, 5167, -5461, 2944, 2612, -3262,
  4532, -5161, -6420, -6739, -19, 4508, -4836, 2317, -4822, -4848,
  -7377, 2243, -3221, -3541, -3569, -339, 652, 3868, 4188, -4502,
  -5142, -3877, 4223, 4828, -5165, 2296, -2315, -2929, 2931, 3580,
  4199, 5159, -2259, -2580, -3249, -3582, -4182, 4543, 4840, -4870,
  5153, -6100, -1938, 2932, -6101, 1923, 2624, -3862, -5150, 3584,
  -4214, 4539, 1924, 3264, 4216, 4522, 333, -1297, 2281, -4228,
  -4541, 6754, -978, 2636, -3578, -4517, -4527, 2921, 3240, 4521,
]

// Use the same fruit and title edges for short/long domains and for zoomed titles.
// The smallest printed logos can be only 54 pixels wide in a sampled frame.
const profiles = width => [.63, .67, ...Array.from({ length: 33 }, (_, i) => .7 + i * .065)].map(scale => {
  const at = (x, y) => Math.round(y * scale) * width + Math.round(x * scale)
  return {
    scale, left: at(4, 14), center: at(10, 14), right: at(17, 14),
    leaf: at(14, 2), first: at(33, 9), second: at(45, 9),
    gap: Math.round(2 * scale),
    offsets: logoEdges.map(d => Math.sign(d) * at(Math.abs(d) % 320, Math.floor(Math.abs(d) / 320))),
  }
})

const scalesByWidth = { 320: profiles(320), 180: profiles(180) }

function yellow(p, i) {
  return p[i] > 173 && p[i + 1] > 115 && p[i + 1] - p[i + 2] > 69
}

function solidMarks(pixels, width, height) {
  const scales = scalesByWidth[width]
  const hits = []
  for (let i = 0; i < pixels.length; i += 4) {
    if (!yellow(pixels, i)) continue
    for (let n = 0; n < scales.length; n++) {
      const profile = scales[n]
      // Anchor on the right rim so the fruit can enter from beyond the left edge.
      const origin = i / 4 - profile.right
      const play = (origin + profile.center) * 4
      if (pixels[play + 2] < 175 || pixels[play] < 175) continue
      const { scale, left, center, right, gap, offsets, leaf, first, second } = profile
      const x = (i / 4) % width - right % width
      const y = (origin - x) / width
      if (x + center % width < 0 || y < 0 || y + 24 * scale > height) continue
      if (x + left % width >= 0 && !yellow(pixels, (origin + left) * 4)) continue
      const tip = (origin + leaf) * 4
      const green = pixels[tip + 1] > 120 && pixels[tip + 1] - pixels[tip] > 20 &&
        pixels[tip + 1] - pixels[tip + 2] > 60
      const firstGold = yellow(pixels, (origin + first) * 4)
      const secondGold = yellow(pixels, (origin + second) * 4)
      if (x + 60 * scale > width) {
        // The rest of an enlarged name can be outside the right edge.
        if (x + 46 * scale < width && pixels[tip + 1] - pixels[tip] > 18 &&
            pixels[tip + 1] - pixels[tip + 2] > 65 && firstGold && secondGold && pixels[play + 2] > 210) {
          hits.push({ x, y, scale, score: .7 })
        }
        continue
      }
      if (scale > 1.3 && !green && !firstGold && !secondGold) continue
      let sum = 0, energy = 0, count = 0
      const clipped = x < gap || x + 80 * scale >= width
      for (let j = 0; j < offsets.length; j++) {
        const offset = offsets[j]
        if (clipped) {
          const column = x + Math.abs(offset) % width
          if (column < gap || column >= width) continue
        }
        const k = 4 * (origin + Math.abs(offset)) + 1
        const delta = (pixels[k] - pixels[k - 4 * gap]) * Math.sign(offset)
        sum += delta
        energy += delta * delta
        count++
      }
      const score = sum / Math.sqrt((energy + 4500) * count)
      // Dark outlines on light backgrounds change the letter edges. Require the
      // green leaf and both golden glyphs before accepting a weaker match.
      if (score > .76 || (score > .49 && green && firstGold && secondGold)) {
        hits.push({ x, y, scale, score })
      }
    }
  }
  const marks = []
  for (const { x, y, scale } of hits.sort((a, b) => b.score - a.score)) {
    const left = Math.max(0, x - 5 * scale)
    const top = Math.max(0, y - 6 * scale)
    const mark = {
      x: left / width, y: top / height,
      w: (Math.min(width, x + 87 * scale) - left) / width,
      h: (Math.min(height, y + 32 * scale) - top) / height,
      type: scale > 1.3 ? 'large-logo' : 'fruit-logo',
    }
    // Keep the true origin even when the enlarged artwork is clipped by the frame.
    mark.art = { x, y, scale }
    if (!marks.some(other => sameMark(other, mark))) marks.push(mark)
  }
  return marks
}

function sameMark(a, b) {
  return Math.abs(a.x + a.w / 2 - b.x - b.w / 2) < .35 * Math.min(a.w, b.w) &&
    Math.abs(a.y + a.h / 2 - b.y - b.h / 2) < .4 * Math.min(a.h, b.h)
}

// Bright background streaks can dominate horizontal contrast. Confirm uncertain
// matches using independent top/bottom edges of the fruit and title.
const verticalEdges = [
  -3851, -3207, 5451, 2272, -4493, 1609, -7377, 6088, 2275, 2268,
  2241, -1295, -5151, -5799, 1961, 1286, 5159, 7106, 1965, 1986,
  -5172, -5831, 6753, 7078, -5827, -2959, -5787, 1980, -7040, -6419,
  2288, 6770, -5819, 2310, 1999, -5794, 3898, -3556, 5178, 4199,
  -5807, -5803, 1935, 7082, 2295, -4538, 2906, 5167, 7423, -4842,
  7109, 5181, 3219, -4211, -5780, 7408, 970, -4527, -5811, -3252,
  3256, -5189,
]
const portraitOffsets = points => points.map(d => Math.sign(d) *
  (Math.floor(Math.abs(d) / 320) * 180 + Math.abs(d) % 320))
const portraitEdges = portraitOffsets(logoEdges)
const portraitVertical = portraitOffsets(verticalEdges)

function verticalScore(pixels, origin, width) {
  const offsets = width === 320 ? verticalEdges : portraitVertical
  let sum = 0, norm = 0
  for (const offset of offsets) {
    const i = (origin + Math.abs(offset)) * 4 + 1
    const delta = (pixels[i] - pixels[i - width * 8]) * Math.sign(offset)
    const value = Math.max(-28, Math.min(28, delta))
    sum += value
    norm += value * value
  }
  return sum / Math.sqrt((norm + 1200) * offsets.length)
}

function addFloatingMarks(pixels, marks, width) {
  const height = width === 320 ? 180 : 320
  const offsets = width === 320 ? logoEdges : portraitEdges
  const edges = new Int16Array(320 * 180)
  for (let i = 2; i < edges.length; i++) edges[i] = pixels[4 * i + 1] - pixels[4 * i - 7]
  const large = marks.filter(m => m.type === 'large-logo')
  const [a,b,c,d,e,f,g,h,i0,j,k,l] = offsets
  const hits = []
  for (let y = 0; y <= height - 24; y++) {
    for (let x = 2; x <= width - 80; x++) {
      const origin = y * width + x
      // Reject on the same first 12 signed edges before computing two norms.
      if (edges[origin+b] + edges[origin+e] + edges[origin+f] + edges[origin+h] +
          edges[origin+i0] + edges[origin+k] - edges[origin-a] - edges[origin-c] -
          edges[origin-d] - edges[origin-g] - edges[origin-j] - edges[origin-l] < 90) continue
      let sum = 0, energy = 0, clipped = 0, norm = 0
      for (let i = 0; i < offsets.length; i++) {
        const offset = offsets[i]
        const delta = offset < 0 ? -edges[origin - offset] : edges[origin + offset]
        sum += delta
        energy += delta * delta
        // Limit the influence of sharp edges when another logo crosses the letters.
        const value = Math.max(-28, Math.min(28, delta))
        clipped += value
        norm += value * value
      }
      const score = Math.max(sum / Math.sqrt((energy + 4500) * offsets.length),
        clipped / Math.sqrt((norm + 1200) * offsets.length))
      if (score < .47) continue
      const candidate = { x: (x - 8) / width, y: (y - 6) / height, w: 96 / width, h: 36 / height, type: 'floating', art: { x, y, scale: 1 } }
      if (score > .74 || (score > .69 && large.some(m =>
        candidate.x < m.x + m.w && candidate.x + candidate.w > m.x &&
        candidate.y < m.y + m.h && candidate.y + candidate.h > m.y))) {
        hits.push({ score, candidate })
      } else {
        const vertical = verticalScore(pixels, origin, width)
        if (vertical > .55 && score + vertical > 1.28) hits.push({ score: (vertical + score) / 2, candidate })
      }
    }
  }
  for (const { candidate } of hits.sort((a, b) => b.score - a.score)) {
    if (!marks.some(other => sameMark(other, candidate))) marks.push(candidate)
  }
}

// When bright scenery hides the name, compare opposing edges on the icon
// itself. The leaf, triangle and round rim must all agree within this frame.
const iconPairs = [
  [2,13,-1,13],[20,12,24,12],[3,17,0,20],[21,16,24,17],[5,9,1,8],[17,8,20,6],
  [5,14,10,14],[18,16,13,16],[12,20,12,16],[8,23,8,20],[7,11,11,13],[11,9,12,14],
  [14,10,13,14],[14,4,11,3],[16,3,16,0],[17,4,20,5],[5,20,3,23],[14,25,14,28],
  [8,25,7,28],[19,22,21,24],[2,15,0,17],[9,8,7,4],[6,19,10,17],[16,21,17,25],
]
const iconOffsets = width => iconPairs.map(([x,y,a,b]) => [(x + y * width) * 4, (a + b * width) * 4])
const iconEdges = { 320: iconOffsets(320), 180: iconOffsets(180) }

// Estimate the translucent white imprint before the original pixels are softened.
// Use the median so a bright object crossing one edge won't light up the wordmark.
function floatingOpacity(pixels, width, mark) {
  const { x, y } = mark.art
  const origin = (y * width + x) * 4 + 1
  const samples = []
  function sample(inside, outside) {
    const background = pixels[origin + outside]
    const foreground = pixels[origin + inside]
    if (background < 220 && foreground !== undefined) {
      samples.push((foreground - background) / (255 - background))
    }
  }
  if (mark.score != null) {
    // The partial match only verified the icon.
    for (const [inside, outside] of iconEdges[width]) sample(inside, outside)
  } else {
    for (const offset of width === 320 ? logoEdges : portraitEdges) {
      const i = Math.abs(offset) * 4
      if (offset > 0) sample(i, i - 8)
      else sample(i - 8, i)
    }
  }
  if (samples.length < 8) return .11
  samples.sort((a, b) => a - b)
  // The coloured replacement stands out more than the original white imprint.
  const alpha = samples[Math.floor(samples.length / 2)] * .5
  return Math.max(.06, Math.min(.15, Math.round(alpha * 100) / 100))
}

function addPartialMarks(pixels, marks, width, height) {
  const points = iconEdges[width]
  let best
  for (let y = 0; y < height - 28; y++) {
    for (let x = 1; x <= width - 78; x++) {
      const i = (y * width + x) * 4 + 1
      if (pixels[i + points[0][0]] - pixels[i + points[0][1]] < 9) continue
      let sum = 0, norm = 0
      for (let j = 0; j < points.length; j++) {
        const edge = points[j]
        const v = Math.max(-30, Math.min(30, pixels[i + edge[0]] - pixels[i + edge[1]]))
        if (j < 4 && v < 9) break
        sum += v
        norm += v * v
      }
      const score = sum / Math.sqrt((norm + 1200) * points.length)
      if (score > .87 && (!best || score > best.score)) {
        best = { x: (x - 6) / width, y: (y - 6) / height, w: 98 / width, h: 40 / height, type: 'floating', score, art: { x, y, scale: 1 } }
      }
    }
  }
  if (best && !marks.some(m => sameMark(m, best))) marks.push(best)
}

// The printed fruit can be foreshortened by a wall or floor. Locate the leaf
// anywhere in the frame, then check the fruit, both gold letters and white URL.
const prints = [
  { // Slanted sign, including a fruit partly outside the frame.
    box: [-25, 5, 82, 31], angle: 25, left: 6,
    gold: [[-6,3],[-1,6],[0,10],[-5,14],[-3,16],[12,14],[13,17],[21,19],[23,21]],
    light: [[-6,8],[-6,10],[5,22],[11,24],[17,27],[23,30],[29,32],[39,38],[44,40],[30,24],[35,29]],
  },
  { // Floor, with the play icon and lettering sheared to the left.
    box: [-34, -5, 104, 30], left: 22,
    gold: [[-18,6],[-6,6],[-4,9],[-13,15],[-21,16],[11,6],[13,6],[22,6],[23,8]],
    light: [[-12,8],[-14,10],[-2,16],[5,16],[14,16],[24,16],[44,16],[51,16],[35,6],[44,7]],
  },
  { // A distant print is too small for the full letter-edge test.
    box: [-7, -2, 27, 11], left: 3,
    gold: [[-3,2],[-2,3],[-1,4],[0,2],[4,3],[7,3]],
    light: [[3,5],[6,5],[10,2],[13,3],[14,5],[16,5]],
  },
]

function printedMarks(pixels, width, height) {
  const hits = []
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 1] < 125 || pixels[i + 1] - pixels[i] < 16 || pixels[i + 1] - pixels[i + 2] < 65) continue
    const x = (i / 4) % width, y = Math.floor(i / 4 / width)
    for (const { box, angle, left, gold, light } of prints) {
      if (x < left || x + box[0] + box[2] > width ||
          y + box[1] + box[3] > height + 2) continue
      const at = ([dx, dy]) => i + (dy * width + dx) * 4
      if (!yellow(pixels, at(gold[0]))) continue
      const a = gold.filter(point => yellow(pixels, at(point))).length / gold.length
      if (a < .77) continue
      const b = light.filter(point => {
        const j = at(point)
        return pixels[j] > 190 && pixels[j + 1] > 183 && pixels[j + 2] > 165
      }).length / light.length
      if (b < .62) continue
      hits.push({ x: (x + box[0]) / width, y: (y + box[1]) / height, w: box[2] / width,
        h: box[3] / height, type: 'print', score: a + b, angle })
    }
  }
  return hits.sort((a, b) => b.score - a.score)
}

// In some releases a second, smaller domain protrudes below a fixed corner logo.
// Extend only if both the golden icon and a separate white and gold line remain.
function coverLowerDomain(pixels, width, height, mark) {
  if (mark.y > .05 || mark.w > .55) return mark
  const x = Math.max(0, Math.round(mark.x * width))
  const w = Math.min(width - x, Math.round(mark.w * width))
  const bottom = Math.round((mark.y + mark.h) * height)
  for (let y = Math.min(height - 1, bottom + Math.round(mark.h * height * .44)); y >= bottom - 2; y--) {
    let rim = 0, white = 0, gold = 0
    for (let dx = 0; dx < w; dx++) {
      const i = ((y * width) + x + dx) * 4
      if (yellow(pixels, i)) {
        if (dx < w * .27) rim++
        else if (dx > w * .55 && dx < w * .86) gold++
      } else if (dx > w * .27 && pixels[i] > 210 && pixels[i + 1] > 205 && pixels[i + 2] > 185) white++
    }
    if (rim > .065 * w && white > .20 * w && gold > .02 * w) {
      return { ...mark, h: (y + 6) / height - mark.y, domainBottom: y + 2 }
    }
  }
  return { ...mark, h: mark.h + 3 / height }
}

export function findFruitMarks(pixels, corners = [], width = 320) {
  const height = width === 320 ? 180 : 320
  const marks = [...corners]
  for (const mark of solidMarks(pixels, width, height)) {
    if (!marks.some(other => sameMark(other, mark))) marks.push(mark)
  }
  for (const mark of printedMarks(pixels, width, height)) {
    const cx = mark.x + mark.w / 2, cy = mark.y + mark.h / 2
    if (!marks.some(m => cx >= m.x && cx <= m.x + m.w && cy >= m.y && cy <= m.y + m.h)) marks.push(mark)
  }
  addFloatingMarks(pixels, marks, width)
  addPartialMarks(pixels, marks, width, height)
  for (const mark of marks) {
    if (mark.type === 'floating' && mark.art) mark.opacity = floatingOpacity(pixels, width, mark)
  }
  return marks.map(m => fruitShape(coverLowerDomain(pixels, width, height, m), width, height))
}

// Match the original art inside the padded detection window. The leaf sits
// higher than the name and the URL extends below it. Keep those gaps clear.
function fruitShape(mark, width, height) {
  if (mark.type) return mark
  // The corner detector includes up to four pixels of search margin.
  const x = mark.x * width + 4, y = mark.y * height + 1
  const scale = (mark.w * width - 8) / 82
  return { ...mark, art: { x, y, scale } }
}

// Only write shaped patches to the analysis canvas after all detection has
// finished. Compute the union before sampling so overlapping marks cannot tint each other.
export function softenFruitMarks(pixels, width, marks) {
  if (!marks.some(m => m.art)) return false
  const height = pixels.length / (width * 4)
  const source = pixels.slice()
  pixels.fill(0)
  for (const mark of marks) {
    if (!mark.art) continue
    const { x, y, scale, extra = 0 } = mark.art
    const large = mark.type === 'large-logo'
    const floating = mark.type === 'floating'
    const radius = large ? 14.6 : floating ? 12.2 : 13
    const left = Math.max(0, Math.floor(x + (10.5 - radius) * scale) - 1)
    const right = Math.min(width, Math.ceil(x + 84 * scale) + 1)
    const edge = Math.max(1, scale)
    for (let i = left; i < right; i++) {
      const u = (i - x) / scale
      const rim = Math.sqrt(Math.max(0, radius ** 2 - (u - 10.5) ** 2))
      let start = rim ? 14.5 - rim : 30
      let end = rim ? 14.5 + rim : 0
      if (u > 8 && u < 22) start = Math.min(start, (large ? -3 : -1) + .09 * (u - 15) ** 2)
      if (u >= 24) start = Math.min(start, 4)
      if (u >= 21) {
        start = Math.min(start, 17)
        end = Math.max(end, floating ? 28 : 29)
      }
      if (end <= start) continue
      const from = Math.max(0, Math.floor(y + start * scale - edge))
      const to = Math.min(height - 1, Math.ceil(Math.max(y + end * scale + extra, mark.domainBottom || 0) + edge))
      const xEdge = Math.min(left === 0 ? edge : i - left + .45, right === width ? edge : right - i - .55)
      for (let j = from; j <= to; j++) {
        const k = (j * width + i) * 4 + 3
        const opacity = Math.min(from === 0 ? edge : j - from + .45,
          to === height - 1 ? edge : to - j + .45, xEdge) / edge
        pixels[k] = Math.max(pixels[k], opacity * 255)
        if (!floating) source[k] = 0
      }
    }
  }
  fillFromSurroundings(source, pixels, width, height)
  return true
}

// Sum colours in a neighbourhood without including any opaque artwork.
// Translucent lettering needs only a small local average to keep scene detail.
function fillFromSurroundings(source, patch, width, height) {
  const stride = (width + 1) * 4
  const sums = new Int32Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let r = 0, g = 0, b = 0, count = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, p = (y + 1) * stride + 4 * (x + 1)
      if (source[i + 3]) {
        r += source[i]
        g += source[i + 1]
        b += source[i + 2]
        count++
      }
      sums[p] = sums[p - stride] + r
      sums[p + 1] = sums[p - stride + 1] + g
      sums[p + 2] = sums[p - stride + 2] + b
      sums[p + 3] = sums[p - stride + 3] + count
    }
  }
  for (let i = 0; i < patch.length; i += 4) {
    if (!patch[i + 3]) continue
    const x = i / 4 % width, y = Math.floor(i / 4 / width)
    for (let radius = 4; radius <= 96; radius += 3) {
      const left = Math.max(0, x - radius) * 4, right = Math.min(width, x + radius + 1) * 4
      const top = Math.max(0, y - radius) * stride, bottom = Math.min(height, y + radius + 1) * stride
      const a = top + left, b = top + right, c = bottom + left, d = bottom + right
      const n = sums[d + 3] + sums[a + 3] - sums[b + 3] - sums[c + 3]
      if (n < 32) continue
      for (let k = 0; k < 3; k++) {
        patch[i + k] = (sums[d + k] + sums[a + k] - sums[b + k] - sums[c + k]) / n
      }
      break
    }
  }
}

// Keep text-only parts of multi-part emblems from getting a second wordmark.
export function brandOpacity(mark) {
  if (mark.type === 'manju-intro-caption' || mark.type === 'emblem') return 0
  if (mark.type === 'floating') return mark.opacity ?? .11
  if (mark.type === 'large-logo') return .22
  if (mark.icon) return 1
  if (mark.type === 'manju-intro' || mark.type === 'letters') return .5
  if (mark.type === 'print' || mark.type === 'prop') return .65
  const corner = (mark.x <= .05 || mark.x + mark.w >= .95) &&
    (mark.y <= .05 || mark.y + mark.h >= .95)
  return corner ? .5 : .85
}
