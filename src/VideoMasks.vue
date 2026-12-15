<script setup>
import { onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { brandOpacity, findFruitMarks, softenFruitMarks } from './watermarks.js'
import { findCornerMarks } from './corner-marks.js'
import { findManjuMarks } from './manju-marks.js'
import { findManjuIntroMarks } from './manju-intro.js'
import { findPropMarks } from './prop-marks.js'

const props = defineProps({ video: HTMLVideoElement, crop: Boolean })
const wordmark = import.meta.env.BASE_URL + 'kuaibo-drama.png'
const marks = shallowRef([])
const ratio = shallowRef(16 / 9)
let detected = []
const picture = shallowRef(null)
let display
let seenShortDramaBadge = false
let context
let frame
let lastScan = -Infinity
let unreadable = false

function sync(time) {
  const video = props.video
  // While buffering a seek the browser still displays the previous frame.
  if (video.seeking || video.readyState < 2) {
    lastScan = -Infinity
    return
  }
  if (video.videoWidth && video.videoHeight) ratio.value = video.videoWidth / video.videoHeight
  if (!unreadable && time !== lastScan) {
    lastScan = time
    try {
      const portrait = video.videoHeight > video.videoWidth
      const w = portrait ? 180 : 320
      const h = portrait ? 320 : 180
      if (!context || context.canvas.width !== w) {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        context = canvas.getContext('2d', { willReadFrequently: true })
      }
      // Present the same frame that was sampled. Native playback continues
      // underneath for audio, PiP and sources that disallow reading pixels.
      const surface = picture.value
      if (surface.width !== video.videoWidth || surface.height !== video.videoHeight) {
        surface.width = video.videoWidth
        surface.height = video.videoHeight
      }
      display ??= surface.getContext('2d')
      display.drawImage(video, 0, 0)
      context.drawImage(surface, 0, 0, w, h)
      const sample = context.getImageData(0, 0, w, h)
      const pixels = sample.data
      const manju = findManjuMarks(pixels, w, h)
      const intro = findManjuIntroMarks(pixels, w, h)
      const corners = findCornerMarks(pixels, w, h)
      seenShortDramaBadge ||= corners.some(mark => mark.type === 'short-drama-badge')
      const propMarks = seenShortDramaBadge ? findPropMarks(pixels, w, h) : []
      const fruit = findFruitMarks(pixels, corners, w)
      detected = [...fruit, ...manju, ...intro, ...propMarks]
      if (softenFruitMarks(pixels, w, fruit)) {
        context.putImageData(sample, 0, 0)
        display.drawImage(context.canvas, 0, 0, surface.width, surface.height)
      }
      surface.hidden = false
    } catch (error) {
      if (picture.value) picture.value.hidden = true
      unreadable = !display || !context || error.name === 'SecurityError'
      detected = []
    }
  }
  marks.value = detected
}

function update(event) {
  if (event?.type === 'pause' || event?.type === 'seeked') lastScan = -Infinity
  sync(props.video.currentTime)
}
function tick(_, metadata) {
  const el = props.video
  sync(metadata?.mediaTime ?? el.currentTime)
  if (!unreadable) frame = el.requestVideoFrameCallback ? el.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
}
const events = ['loadeddata', 'seeking', 'seeked', 'pause', 'ended', 'timeupdate']
onMounted(() => {
  for (const event of events) props.video.addEventListener(event, update)
  update()
  tick()
})
onBeforeUnmount(() => {
  for (const event of events) props.video.removeEventListener(event, update)
  if (frame != null) {
    if (props.video.cancelVideoFrameCallback) props.video.cancelVideoFrameCallback(frame)
    else cancelAnimationFrame(frame)
  }
})
</script>

<template>
  <div class="mark-field" :class="{ crop }" :style="{ '--media-ratio': ratio }" aria-hidden="true">
    <canvas ref="picture" hidden></canvas>
    <div v-for="(mark, i) in marks" :key="i" class="mark-shade" :class="[mark.type, { fitted: mark.art }]"
      :style="{ left: mark.x * 100 + '%', top: mark.y * 100 + '%', width: mark.w * 100 + '%', height: mark.h * 100 + '%',
        transform: mark.angle ? 'rotate(' + mark.angle + 'deg)' : undefined }">
      <img v-if="brandOpacity(mark)" :src="wordmark" alt="" :style="{ opacity: brandOpacity(mark) }" />
    </div>
  </div>
</template>

<style scoped>
.mark-field {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(100cqw, 100cqh * var(--media-ratio));
  height: min(100cqh, 100cqw / var(--media-ratio));
  overflow: hidden;
  pointer-events: none;
}
.mark-field canvas { width: 100%; height: 100% }
.mark-field.crop {
  width: max(100cqw, 100cqh * var(--media-ratio));
  height: max(100cqh, 100cqw / var(--media-ratio));
}
.mark-shade {
  position: absolute;
  -webkit-backdrop-filter: blur(clamp(5px, 1.3cqw, 27px));
  backdrop-filter: blur(clamp(5px, 1.3cqw, 27px));
  mask-image: linear-gradient(to right, transparent, black 3.5%, black 96.5%, transparent),
              linear-gradient(transparent, black 8%, black 92%, transparent);
  mask-composite: intersect;
}
.mark-shade img {
  position: absolute;
  inset: 13%;
  width: 74%;
  height: 74%;
  object-fit: contain;
}
.fitted {
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
.large-logo img { inset: 25%; width: 50%; height: 50% }
.manju-intro {
  -webkit-backdrop-filter: blur(clamp(10px, 2.6cqw, 52px));
  backdrop-filter: blur(clamp(10px, 2.6cqw, 52px));
}
.manju-intro-caption {
  clip-path: polygon(0 40%, 39% 40%, 39% 0, 61% 0, 61% 40%, 100% 40%,
    100% 60%, 61% 60%, 61% 100%, 39% 100%, 39% 60%, 0 60%);
}
</style>
