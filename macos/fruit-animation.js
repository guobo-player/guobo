// The same animation runs over portrait and landscape footage, including after
// a seek. Work in the detector's 180px short-side space, independently per frame.
export function markFruitAnimation(pixels, width, height, marks) {
  const cx = width / 2, cy = height / 2
  const center = cx - (width === 180 ? 4 : 0)
  // Hold the icon still as the lettering expands and clips at the frame edge.
  // The spinning leaf reaches beyond the static title's fitted outline.
  function expanded() {
    return { x: (cx - 90) / width, y: (cy - 35) / height, w: 180 / width, h: 70 / height,
      type: 'large-logo', icon: true, art: { x: center - 76, y: cy - 34, scale: 2.14 } }
  }
  const title = marks.find(m => m.type === 'large-logo' &&
    Math.abs((m.x + m.w / 2) * width - cx) < 15 && Math.abs((m.y + m.h / 2) * height - cy) < 12)
  if (title) {
    // A complete title already has its own patch. Never stack an animation
    // patch on the same artwork during the transition to the smaller title.
    if (title.art.scale > 1.58) Object.assign(title, expanded())
    return
  }

  const gold = i => pixels[i] > 143 && pixels[i + 1] > 100 &&
    pixels[i] - pixels[i + 1] > 5 && pixels[i + 1] - pixels[i + 2] > 46
  const green = i => pixels[i + 1] > 98 && pixels[i + 1] - pixels[i] > 15 &&
    pixels[i + 1] - pixels[i + 2] > 54
  const at = (x, y) => (y * width + x) * 4
  const icon = (x, y, side) => ({
    x: (x - side / 2) / width, y: (y - side / 2) / height,
    w: side / width, h: side / height, icon: true,
  })

  // The bouncing fruit has a solid centre (no white play triangle), a green
  // leaf just above its right half, and a clear rim on all four sides.
  for (let y = cy - 76; y < cy + 3; y++) {
    for (let x = cx - 22; x < cx + 8; x++) {
      if (!green(at(x, y)) || !gold(at(x - 2, y + 8))) continue
      let count = 0, sumX = 0, sumY = 0, leaves = 0
      for (let j = y - 2; j <= y + 15; j++) {
        for (let i = x - 10; i <= x + 5; i++) {
          const index = at(i, j)
          if (j <= y + 2 && Math.abs(i - x) <= 3 && green(index)) leaves++
          if (j < y + 2 || !gold(index)) continue
          count++
          sumX += i
          sumY += j
        }
      }
      if (leaves < 5 || count < 65 || count > 145) continue
      const mx = Math.round(sumX / count), my = Math.round(sumY / count)
      if (mx < x - 6 || mx > x || my < y + 6 || my > y + 11) continue
      if (![0, -3, 3, -3 * width, 3 * width].every(d => gold(at(mx, my) + d * 4))) continue
      if ([-8, 8, -8 * width, 8 * width].some(d => gold(at(mx, my) + d * 4))) continue
      // Leave room for the transparent corners of the round app icon.
      marks.push(icon(mx + .5, my - 1, 28))
      return
    }
  }

  // Between the bounce and the fully formed title the leaf vanishes. Check
  // the two gold arcs and the clear band above them before covering the spin.
  let left = 0, right = 0, top = 0, span = 0, outside = 0, gaps = 0
  for (let y = -24; y <= 11; y++) {
    let last
    for (let x = -26; x <= 26; x++) {
      const k = at(center + x, cy + y)
      if (!gold(k) || pixels[k] < 175 || pixels[k + 1] - pixels[k + 2] < 65) continue
      if (y < -20) { outside++; continue }
      if (x < -3) left++
      if (x > 3) right++
      if (y < -8) top++
      span = Math.max(span, Math.abs(x))
      if (last !== undefined && x > last + 2) gaps++
      last = x
    }
  }
  if (outside > 8 || left < 40 || right < 28 || top < 12 || gaps < 8 || left + right > 710) return
  let wing = 0
  for (let x = -68; x <= -36; x++) {
    if (gold(at(center + x, cy)) && gold(at(center + x, cy + 6))) wing++
  }
  if (wing < 3) {
    marks.push(icon(center + .5, cy - 3, Math.min(82, span * 3 + 7)))
  } else {
    // The name and URL have started unfolding to the sides. Reuse the fitted
    // background patch until the normal full-title detector takes over.
    marks.push(expanded())
  }
}
