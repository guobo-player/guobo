// Sparse color points from the verified yellow fruit and adjacent white domain lettering.
const profiles = [{"w":320,"h":180,"rect":[0.013,0.008,0.272,0.154],"samples":[[[9,10],[12,10],[18,10],[21,10],[33,10],[36,10],[6,14],[18,12],[21,14],[33,12],[36,12],[45,14],[3,14],[3,16],[6,16],[18,18],[21,16],[33,16],[36,16],[45,16],[3,20],[6,20],[12,22],[15,20],[21,20],[9,24],[12,24],[15,24]],[[60,10],[72,10],[57,12],[60,12],[69,12],[12,14],[15,14],[54,14],[12,16],[15,16],[66,16],[60,18],[27,22],[36,22],[51,22],[81,22],[27,24],[30,24],[36,24],[42,24],[48,24],[51,24],[57,24],[75,24]]]},{"w":180,"h":320,"rect":[0.012,0.007,0.475,0.071],"samples":[[[36,6],[15,10],[33,8],[36,8],[45,8],[9,10],[12,10],[6,12],[18,12],[6,16],[12,18],[15,16],[30,16],[39,16],[42,16],[45,16],[63,16],[66,16],[72,16],[75,16],[81,16],[9,20],[12,20],[15,20],[42,20]],[[60,6],[69,6],[60,10],[66,10],[12,14]]]},{"w":180,"h":320,"rect":[0.014,0.01,0.474,0.09],"samples":[[[21,6],[48,6],[81,6],[21,8],[33,8],[36,10],[48,8],[51,8],[18,14],[21,12],[33,12],[36,12],[48,12],[6,14],[6,16],[18,16],[21,16],[12,18],[9,20],[12,20],[15,20],[60,22]],[[57,8],[72,8],[12,10],[63,10],[69,10],[75,10],[12,12],[15,14],[57,12],[60,12],[69,12],[75,12],[12,16],[60,16],[33,22],[36,22],[42,22],[45,22],[51,22]]]}]

// Boxed short-drama badge with a yellow fruit, white characters and a black header.
profiles.push({
  type: 'short-drama-badge',
  w: 320, h: 180, rect: [3 / 320, 3 / 180, 86 / 320, 27 / 180],
  samples: [
    [[5,14],[7,18],[11,20],[14,11],[15,17],[18,13],[47,8],[34,4],[35,9],[39,4],[32,12],
      [45,4],[50,3],[71,17],[30,22],[36,17],[64,22],[66,17],[81,17],[30,17],[35,22]],
    [[11,13],[13,15],[11,15],[69,6],[56,4],[59,7],[62,11],[67,11],[55,10],[73,12],[75,5]],
    [[3,6],[3,20],[7,4],[19,6],[20,20],[21,10],[27,4],[27,9],[29,13],
      [35,13],[76,13],[77,7],[80,10],[31,3],[32,19],[38,19],[42,20],[50,19]],
  ],
})

function colorMatches(kind, red, green, blue) {
  if (kind === 2) return Math.max(red, green, blue) < 74
  if (kind === 0) return red > 183 && green > 106 && green > red * .53 &&
    green < red * .98 && blue < green * .62 && red - green > 12
  return red > 170 && green > 170 && blue > 170 &&
    Math.max(red, green, blue) - Math.min(red, green, blue) < 50
}

export function findCornerMarks(data, width, height) {
  if (!data || data.length !== width * height * 4 || !width || !height) return []
  return cornerScores(data, width, height)
    .filter(mark => mark.score >= .85 ** 2)
    .map(({ x, y, w, h, type }) => {
      const left = Math.max(0, x - .012)
      const top = Math.max(0, y - .012)
      return {
        ...(type && { type }),
        x: left,
        y: top,
        w: Math.min(1, x + w + .014) - left,
        h: Math.min(1, y + h + .014) - top,
      }
    })
}

function cornerScores(data, width, height) {
  const marks = []
  const matches = (kind, i) => colorMatches(kind, data[i], data[i + 1], data[i + 2])
  for (const right of [false,true]) {
    for (const bottom of [false,true]) {
      // Move the same artwork to each corner without mirroring the lettering.
      let best
      for (const profile of profiles) {
        if ((width > height) !== (profile.w > profile.h)) continue
        const [left, top, span, depth] = profile.rect
        for (const size of [.96, 1, 1.04]) {
          const w = span * size, h = depth * size
          const anchorX = right ? 1 - w - left : left
          const anchorY = bottom ? 1 - h - top : top
          for (const shiftX of [0, -1, 1, -3, 3]) {
            position: for (const shiftY of [0, -1, 1, -2, 2]) {
              const x = Math.max(0, anchorX + shiftX / width)
              const y = Math.max(0, anchorY + shiftY / height)
              let score = 1
              for (let kind = 0; kind < profile.samples.length; kind++) {
                const samples = profile.samples[kind]
                const minimum = kind === 0 ? .74 : kind === 1 ? .82 : .9
                const maxMisses = Math.floor(samples.length * (1 - minimum) + 1e-6)
                let hits = 0
                for (let n = 0; n < samples.length; n++) {
                  const [px, py] = samples[n]
                  const qx = Math.round((x + size * px / profile.w) * width)
                  const qy = Math.round((y + size * py / profile.h) * height)
                  const i = (qy * width + qx) * 4
                  if ((qx < width && (matches(kind, i) || matches(kind, i - width * 4) || matches(kind, i + width * 4))) ||
                      (qx > 0 && qx <= width && matches(kind, i - 4)) ||
                      (qx + 1 < width && matches(kind, i + 4))) hits++
                  else if (n + 1 - hits > maxMisses) continue position
                }
                if (kind !== 2) score *= hits / samples.length
              }
              if (!best || best.score < score) best = { x,y,w,h,score,type:profile.type }
            }
          }
        }
      }
      if (best) marks.push(best)
    }
  }
  return marks
}
