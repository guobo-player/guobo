// Each profile describes adjacent light and dark points in the printed
// artwork. Differences between pixels keep flat colors and lighting out
// of the match. Measurements use a 320-pixel reference frame.
const profiles = [
  {
    // Slanted sign lettering and visible domain.
    width: 50, height: 25,
    edges: [
      [28,15,0,1,-75],[41,7,1,0,-71],[41,17,0,1,71],[25,19,0,1,71],[40,13,1,0,-70],
      [35,14,0,1,-70],[39,14,0,1,-70],[36,14,0,1,-69],[44,17,0,1,69],[18,20,0,1,68],
      [41,8,1,0,-67],[29,10,1,0,-67],[17,20,0,1,67],[21,13,1,0,66],[26,15,0,1,-66],
      [31,10,1,0,65],[37,19,0,1,-64],[48,20,1,0,-64],[45,17,0,1,63],[30,13,1,0,62],
      [35,11,0,1,-60],[48,16,0,1,60],[21,23,0,1,-59],[28,13,1,0,-58],[20,15,1,0,57],
      [35,19,1,0,56],[34,20,1,0,56],[38,20,1,0,56],[48,18,1,0,-54],[15,23,1,0,54],
      [43,18,1,0,53],[35,12,1,0,51],[22,19,0,1,51],[25,23,1,0,-51],[37,8,0,1,-50],
      [34,10,1,0,49],[31,14,0,1,-49],[33,21,0,1,49],
    ],
  },
  {
    // Chest print, including the small orange emblem.
    width: 37, height: 18,
    edges: [
      [7,1,0,1,37],[1,2,1,0,31],[30,11,0,1,31],[1,3,1,0,30],[28,8,0,1,-29],
      [23,3,1,0,28],[33,12,0,1,28],[9,1,0,1,27],[28,10,0,1,27],[23,7,0,1,-26],
      [1,4,0,1,25],[9,7,1,0,25],[24,7,0,1,-25],[26,11,0,1,25],[30,8,1,0,24],
      [12,9,0,1,-23],[31,12,0,1,23],[12,1,0,1,22],[6,4,0,1,-22],[10,6,0,1,22],
      [34,15,0,1,-22],[31,4,0,1,-21],[22,7,1,0,21],[20,11,0,1,-21],[28,13,1,0,21],
      [26,5,0,1,-20],[29,9,1,0,20],[27,5,1,0,19],[15,8,0,1,19],[21,10,1,0,-19],
      [19,2,1,0,18],[30,5,1,0,-18],[11,9,0,1,-18],[12,8,0,1,17],[6,2,1,0,16],
      [8,3,1,0,-16],[14,4,0,1,-16],[19,4,0,1,16],
    ],
  },
  {
    // Small print on the eyemask.
    width: 22, height: 12,
    edges: [
      [15,3,0,1,61],[2,3,1,0,60],[14,6,0,1,-52],[16,6,1,0,-52],[3,4,1,0,-51],
      [4,2,1,0,-50],[6,5,0,1,50],[5,5,0,1,48],[16,5,1,0,-48],[10,6,0,1,44],
      [9,6,0,1,42],[16,3,0,1,40],[15,4,1,0,-38],[13,6,0,1,-38],[3,2,0,1,36],
      [6,3,1,0,-32],[18,5,0,1,-32],[13,5,1,0,31],[8,4,0,1,-30],[11,5,0,1,-30],
      [16,4,0,1,29],[9,2,0,1,28],[10,3,1,0,26],[3,5,0,1,-25],[13,3,1,0,-22],
      [10,7,1,0,-22],[9,5,1,0,21],[7,4,1,0,20],[15,8,1,0,-18],[4,3,0,1,-17],
      [9,3,1,0,-17],[12,5,0,1,-17],[2,6,1,0,-17],[6,2,0,1,16],[7,6,1,0,-16],
      [8,6,1,0,-16],[17,8,1,0,-16],[4,5,1,0,-15],
    ],
  },
]

const scales = [1, .94, 1.06, .88, 1.12]

function scanTemplate(luma, width, height, profile) {
  const ratio = width / 320
  let best
  for (const size of scales) {
    const scale = size * ratio
    const w = Math.round(profile.width * scale), h = Math.round(profile.height * scale)
    if (w > width || h > height) continue
    const offset = (x, y) => Math.round(x * scale) + Math.round(y * scale) * width
    const points = profile.edges
      .map(([x, y, dx, dy, expected]) => {
        const start = offset(x, y), end = offset(x + dx, y + dy)
        return expected < 0 ? [end, start, -expected] : [start, end, expected]
      })
      .filter(([a, b]) => a !== b)
    if (points.length < 27) continue
    const norm = Math.sqrt(points.reduce((total, [, , value]) => total + value ** 2, 0))
    const anchors = points.slice(0, 4)
    for (let y = 0; y <= height - h; y++) {
      for (let x = 0; x <= width - w; x++) {
        const index = y * width + x
        let aligned = 0
        for (let n = 0; n < anchors.length; n++) {
          const contact = anchors[n]
          if (luma[index + contact[1]] - luma[index + contact[0]] > 5) aligned++
        }
        if (aligned < 3) continue

        let dot = 0, energy = 0, matches = 0
        for (let n = 0; n < points.length; n++) {
          const contact = points[n]
          const actual = luma[index + contact[1]] - luma[index + contact[0]]
          dot += actual * contact[2]
          energy += actual * actual
          if (actual > 0) matches++
        }
        if (matches < points.length * .72 || energy < norm ** 2 * .09) continue
        const score = dot / (norm * Math.sqrt(energy))
        if (score >= .85 && (!best || score > best.score)) best = { x, y, w, h, score }
      }
    }
    if (best?.score >= .94) break
  }
  if (!best) return
  const pad = Math.max(1, Math.round(ratio * 2))
  const x = Math.max(0, best.x - pad), y = Math.max(0, best.y - pad)
  return {
    x: x / width,
    y: y / height,
    w: (Math.min(width, best.x + best.w + pad) - x) / width,
    h: (Math.min(height, best.y + best.h + pad) - y) / height,
    type: 'prop',
  }
}

export function findPropMarks(pixels, width, height) {
  if (!pixels || !width || !height || width < height || pixels.length !== width * height * 4) return []
  const luma = new Uint8Array(width * height)
  for (let i = 0; i < luma.length; i++) {
    luma[i] = (pixels[i * 4] + 2 * pixels[i * 4 + 1] + pixels[i * 4 + 2]) >> 2
  }
  return profiles.map(profile => scanTemplate(luma, width, height, profile)).filter(Boolean)
}
