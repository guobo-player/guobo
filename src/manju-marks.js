// Coordinates are relative to the artwork at a 320-pixel video long edge.
// The logo has a dark button, cyan and white title, and a solid cyan band.
const logo = {
  size: [88, 27],
  cyan: [[45,5],[49,8],[55,11],[61,9],[11,9],[7,15],[19,5],[34,17],[72,17],[78,23],[48,23],[61,22],[84,18],[84,22]],
  white: [[60,6],[65,9],[69,11],[72,9],[77,6],[11,13],[18,12],[18,17],[13,20]],
  dark: [[14,13],[15,14],[14,15],[34,7],[34,12],[82,8],[82,12],[49,14],[72,14]],
  band: [36,43,50,57,64,71,78,83].map(x => [x, 18]),
}

// The bar has pale text followed by the cyan "ac" and gold ".com". Compare
// ink to the local background because the bar is translucent.
const domain = {
  size: [89, 12],
  pale: [[9,5],[12,6],[18,5],[22,6],[26,5],[31,5],[35,5],[43,5],[48,6],[52,5],[57,6],[61,6]],
  cyan: [[64,5],[66,6],[68,5],[70,6],[72,5]],
  gold: [[75,6],[77,5],[79,6],[81,5],[83,6]],
  rim: [10,17,24,31,38,45,52,59,66,73,80].map(x => [x, 0]),
}

const landscapeScales = [1, .97, 1.03]
const portraitScales = [1, .92, .84, .76, .69, .63, .57, .52]
const portraitDomainScales = [.57, .54, .6]

// Brightness traces across the two labels, recorded relative to the row
// above the lettering. They verify the glyph spacing on top of the colors.
const domainLettering = [
  [1,0,7,11,9,13,9,1,1,4,5,11,4,-1,1,10,10,11,12,10,1,7,12,12,10,8,1,0,0,0,10,5,12,8,12,6,13,7,11,7,11,7,10,9,9,11,7,11],
  [1,4,12,12,12,11,10,1,10,14,10,12,12,6,3,12,6,12,5,12,2,7,14,9,13,11,8,0,10,9,12,11,11,3,4,10,13,11,10,3,0,0,0,2,10,5,12,6],
].map(trace => {
  const mean = trace.reduce((sum, value) => sum + value, 0) / trace.length
  const norm = Math.sqrt(trace.reduce((sum, value) => sum + (value - mean) ** 2, 0))
  return trace.map(value => (value - mean) / norm)
})

function cyanTint(data, i) {
  return data[i + 1] + data[i + 2] - 2 * data[i]
}

function logoScore(data, index, profile) {
  let cyan = 0
  for (const point of profile.cyan) {
    const i = index + point
    const r = data[i], g = data[i + 1], b = data[i + 2]
    if (g > 104 && b > 82 && g - r > 31 && b - r > 18) cyan++
  }
  if (cyan < 9) return 0

  let white = 0
  for (const point of profile.white) {
    const i = index + point
    const r = data[i], g = data[i + 1], b = data[i + 2]
    if (Math.min(r, g, b) > 162 && Math.max(r, g, b) - Math.min(r, g, b) < 48) white++
  }
  if (white < 6) return 0

  let dark = 0
  for (const point of profile.dark) {
    const i = index + point
    if (Math.max(data[i], data[i + 1], data[i + 2]) < 88) dark++
  }
  if (dark < 6) return 0

  let band = 0
  for (const point of profile.band) {
    const i = index + point
    if (data[i + 1] - data[i] > 25 && data[i + 2] - data[i] > 15) band++
  }
  return band < 6 ? 0 : cyan + white + dark + band
}

function letteringSimilarity(data, index, profile) {
  const [above, upper, lower] = profile.letterRows
  let sum = 0, squares = 0, permanent = 0, redirect = 0
  for (const [column, offset] of profile.letterColumns.entries()) {
    const a = index + above + offset
    const b = index + upper + offset
    const c = index + lower + offset
    const ink = (data[b] + data[b + 1] + data[b + 2] + data[c] + data[c + 1] + data[c + 2]) / 2
    const contrast = ink - data[a] - data[a + 1] - data[a + 2]
    sum += contrast
    squares += contrast ** 2
    permanent += domainLettering[0][column] * contrast
    redirect += domainLettering[1][column] * contrast
  }
  return Math.max(permanent, redirect) / Math.sqrt(squares - sum ** 2 / profile.letterColumns.length)
}

function domainScore(data, index, profile, logoVisible) {
  let cyan = 0
  for (const point of profile.cyan) {
    const i = index + point
    const shade = cyanTint(data, i)
    if (shade > 17 && shade - cyanTint(data, i - profile.edge) > 15) cyan++
  }
  if (cyan < 3) return 0

  let gold = 0
  for (const point of profile.gold) {
    const i = index + point
    const shift = Math.min(data[i], data[i + 1]) - data[i + 2]
    const before = i - profile.edge, after = i + profile.edge
    const background = Math.min(
      Math.min(data[before], data[before + 1]) - data[before + 2],
      Math.min(data[after], data[after + 1]) - data[after + 2],
    )
    if (shift > 16 && shift - background > 11) gold++
  }
  if (gold < 3) return 0

  let pale = 0
  for (const point of profile.pale) {
    const i = index + point
    const ink = data[i] + data[i + 1] + data[i + 2]
    const before = i - profile.edge
    if (ink > 47 + data[before] + data[before + 1] + data[before + 2]) pale++
  }
  if (pale < 6) return 0

  let rim = 0
  for (const point of profile.rim) {
    const top = index + point, bottom = top + profile.bottom
    if (cyanTint(data, top) - cyanTint(data, top + profile.rimGap) > 9 ||
        cyanTint(data, bottom) - cyanTint(data, bottom - profile.rimGap) > 9) rim++
  }
  if (rim < 5) return 0

  const similarity = letteringSimilarity(data, index, profile)
  const minimum = logoVisible ? .27 : .48
  return similarity >= minimum ? cyan + gold + pale + 2 * rim + 14 * similarity : 0
}

function scan(data, width, height, artwork, logoVisible = false) {
  const ratio = Math.max(width, height) / 320
  const stride = width * 4
  const portrait = height > width
  const isDomain = artwork === domain
  const scales = portrait ? (isDomain ? portraitDomainScales : portraitScales) : landscapeScales
  const scoreAt = isDomain ? domainScore : logoScore
  const anchor = isDomain ? 1 : 7
  const anchorThreshold = isDomain ? 8 : 25
  let best
  for (const size of scales) {
    const scale = size * ratio
    const [w, h] = artwork.size.map(dimension => Math.round(dimension * scale))
    if (w > width || h > height || h < 5) continue
    const profile = {
      edge: Math.max(1, Math.round(3 * scale)) * stride,
      bottom: (h - 1) * stride,
      rimGap: Math.max(1, Math.round(2 * scale)) * stride,
    }
    for (const [kind, points] of Object.entries(artwork)) {
      if (kind === 'size') continue
      profile[kind] = points.map(([x, y]) => Math.round(y * scale) * stride + Math.round(x * scale) * 4)
    }
    if (isDomain) {
      profile.letterRows = [2, 5, 6].map(y => Math.round(y * scale) * stride)
      profile.letterColumns = domainLettering[0].map((_, x) => Math.round((x + 5) * scale) * 4)
    }
    const focus = profile.cyan[anchor]
    // Smaller profiles have less separation between the sample points.
    const weight = portrait ? Math.sqrt(size) : 1
    for (let y = 0; y <= height - h; y++) {
      for (let x = 0; x <= width - w; x++) {
        const index = y * stride + x * 4
        const i = index + focus
        if (Math.min(data[i + 1], data[i + 2]) - data[i] < anchorThreshold) continue
        const score = scoreAt(data, index, profile, logoVisible) * weight
        if (score && (!best || score > best.score)) best = { x, y, w, h, score }
      }
    }
  }
  if (!best) return
  const { x, y, w, h } = best
  const pad = Math.max(1, Math.round(ratio * (isDomain ? 5 : 4)))
  const left = Math.max(0, x - pad)
  const top = Math.max(0, y - pad)
  return {
    x: left / width,
    y: top / height,
    w: (Math.min(width, x + w + pad) - left) / width,
    h: (Math.min(height, y + h + pad) - top) / height,
  }
}

export function findManjuMarks(data, width, height) {
  if (!data || !width || !height || data.length !== width * height * 4) return []
  const corner = scan(data, width, height, logo)
  return [
    corner,
    scan(data, width, height, domain, Boolean(corner)),
  ].filter(Boolean)
}
