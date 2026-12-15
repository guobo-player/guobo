import { findCornerMarks } from '../src/corner-marks.js'
import { brandOpacity, findFruitMarks, softenFruitMarks } from '../src/watermarks.js'
import { findManjuMarks } from '../src/manju-marks.js'
import { findManjuIntroMarks } from '../src/manju-intro.js'
import { findPropMarks } from '../src/prop-marks.js'
import { markFruitAnimation } from './fruit-animation.js'

// One JavaScriptCore context per playing item, with no network or file bindings.
let badge = false
export function scan(pixels, width, height) {
  const corners = findCornerMarks(pixels, width, height)
  badge ||= corners.some(m => m.type === 'short-drama-badge')
  const marks = [
    ...findFruitMarks(pixels, corners, width),
    ...findManjuMarks(pixels, width, height),
    ...findManjuIntroMarks(pixels, width, height),
    ...(badge ? findPropMarks(pixels, width, height) : []),
  ]
  markFruitAnimation(pixels, width, height, marks)
  const patched = softenFruitMarks(pixels, width, marks)
  // For a lone bouncing icon there is no lettering to patch behind it.
  if (!patched && marks.some(m => m.icon)) pixels.fill(0)
  return marks.map(m => [m.x, m.y, m.w, m.h, brandOpacity(m), m.angle ?? 0,
    m.icon ? 3 : m.type === 'large-logo' ? 2 : m.art ? 1 : 0])
}
