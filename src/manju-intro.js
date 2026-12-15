// Sample the interior colors of the play icon, title and domain at a 320 px reference width.
const groups = [
  ['cyan', 8, [[32, 15], [16, 63], [48, 47], [2, 32], [12, 14], [48, 27], [46, 3], [34, 59], [1, 50], [22, 10], [35, 5], [42, 18]]],
  ['cyan', 8, [[80, 29], [109, 17], [59, 42], [105, 41], [59, 19], [91, 16], [89, 41], [75, 15], [99, 28], [73, 41], [67, 29], [109, 32]]],
  ['white', 6, [[33, 31], [12, 50], [12, 27], [33, 53], [25, 18], [42, 42], [17, 38], [23, 48]]],
  ['dark', 5, [[30, 36], [21, 46], [21, 27], [21, 36], [27, 30], [27, 42]]],
  ['white', 8, [[137, 29], [163, 16], [113, 44], [161, 44], [116, 18], [145, 43], [153, 29], [128, 41], [146, 17], [122, 29], [134, 16], [163, 32]]],
  ['white', 7, [[109, 60], [162, 54], [57, 54], [81, 55], [140, 60], [68, 60], [92, 61], [118, 55], [101, 61], [150, 54], [76, 60], [93, 55]]],
]
const sizes = [.70, .78, .86, .94, .98, 1, 1.04, 1.08, 1.16, 1.24, 1.32]
const rectWidth = 168
const rectHeight = 65

function cyanTint(data, i) {
  return Math.min(data[i + 1], data[i + 2]) - data[i]
}

function matches(data, i, kind, faded) {
  const red = data[i], green = data[i + 1], blue = data[i + 2]
  if (kind === 'cyan') return faded
    ? Math.min(green, blue) - red > 5 && green > 100 && blue > 76
    : Math.min(green, blue) - red > 55 && green > 140 && blue > 105
  const max = Math.max(red, green, blue)
  if (kind === 'dark') return max < (faded ? 170 : 78)
  const min = Math.min(red, green, blue)
  return faded ? min > 110 && max - min < 120 : min > 170 && max - min < 57
}

function templateScore(data, index, samples, faded) {
  let score = 0
  for (const [kind, minimum, offsets] of samples) {
    let hits = 0
    for (const offset of offsets) if (matches(data, index + offset, kind, faded)) hits++
    if (hits < minimum - (faded && kind === 'cyan' ? 1 : 0)) return 0
    score += hits
  }
  return score
}

function findCaption(data, width, height, { x, y, scaleX, scaleY }) {
  const stride = width * 4
  const gap = Math.max(1, Math.round(2 * scaleY))
  const offset = gap * stride
  const strips = [[3, 65], [102, 166]]
  let bestScore = 0
  let lineY
  const usedRows = new Set()
  for (let shift = 6; shift <= 16; shift++) {
    const row = Math.round(y - shift * scaleY)
    if (row < gap || row + gap >= height || usedRows.has(row)) continue
    usedRows.add(row)
    const scores = strips.map(([left, right]) => {
      let hits = 0, count = 0
      for (let px = left; px < right; px += 3) {
        const i = row * stride + (x + Math.round(px * scaleX)) * 4
        if (cyanTint(data, i) - Math.max(cyanTint(data, i - offset), cyanTint(data, i + offset)) > 10) hits++
        count++
      }
      return hits / count
    })
    if (Math.min(...scores) < .43 || scores[0] + scores[1] <= bestScore) continue
    bestScore = scores[0] + scores[1]
    lineY = row
  }
  if (lineY === undefined) return
  return rectangle(x - 3 * scaleX, lineY - 6 * scaleY, x + (rectWidth + 3) * scaleX,
    lineY + 6 * scaleY, width, height, 'manju-intro-caption')
}

function rectangle(x1, y1, x2, y2, width, height, type) {
  const left = Math.max(0, x1)
  const top = Math.max(0, y1)
  return { x: left / width, y: top / height, w: (Math.min(width, x2) - left) / width,
    h: (Math.min(height, y2) - top) / height, type }
}

export function findManjuIntroMarks(data, width, height) {
  if (!data || width < 120 || height < 80 || data.length !== width * height * 4) return []
  const stride = width * 4
  const step = Math.max(1, Math.round(width / 320))
  let best
  for (const size of sizes) {
    const scaleX = size * width / 320
    for (const stretch of [1, .94, 1.06]) {
      const scaleY = scaleX * stretch
      const w = Math.round(rectWidth * scaleX), h = Math.round(rectHeight * scaleY)
      const samples = groups.map(([kind, minimum, points]) => [kind, minimum, points.map(
        ([x, y]) => Math.round(y * scaleY) * stride + Math.round(x * scaleX) * 4,
      )])
      const cyan = samples[1][2][0]
      const white = samples[2][2][0]
      // The large imprint stays in the middle of the image, unlike the corner and moving marks.
      const minX = Math.max(0, Math.floor(width * .44 - w / 2))
      const maxX = Math.min(width - w, Math.ceil(width * .56 - w / 2))
      const minY = Math.max(0, Math.floor(height * .43 - h / 2))
      const maxY = Math.min(height - h, Math.ceil(height * .62 - h / 2))
      for (let y = minY; y <= maxY; y += step) {
        for (let x = minX; x <= maxX; x += step) {
          const index = y * stride + x * 4
          if (!matches(data, index + cyan, 'cyan', true) || !matches(data, index + white, 'white', true)) continue
          const score = templateScore(data, index, samples, false)
          if (score) {
            if (!best?.opaque || score > best.score) best = { x, y, scaleX, scaleY, score, opaque: true }
          } else if (!best?.opaque) {
            // While the imprint fades, also require the thin lines above the artwork.
            const faded = templateScore(data, index, samples, true)
            if (!faded || faded <= (best?.score || 0)) continue
            const caption = findCaption(data, width, height, { x, y, scaleX, scaleY })
            if (caption) best = { x, y, scaleX, scaleY, score: faded, caption }
          }
        }
      }
    }
  }
  if (!best) return []
  const { x, y, scaleX, scaleY } = best
  const main = rectangle(x - 7 * scaleX, y - 4 * scaleY, x + (rectWidth + 7) * scaleX,
    y + (rectHeight + 8) * scaleY, width, height, 'manju-intro')
  const caption = best.caption || findCaption(data, width, height, best)
  return caption ? [main, caption] : [main]
}
