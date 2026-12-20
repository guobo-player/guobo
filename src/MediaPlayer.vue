<script setup>
import VideoMasks from './VideoMasks.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  CircleAlert, FastForward, LoaderCircle, Maximize, Minimize, Pause, PictureInPicture2,
  Play, Rewind, RotateCcw, SkipBack, SkipForward, Volume2, VolumeX,
} from 'lucide-vue-next'

const props = defineProps({
  src: { type: String, required: true },
  title: String,
  start: { type: Number, default: 0 },
  hasPrev: Boolean,
  hasNext: Boolean,
  canSwitch: Boolean,
  immersive: Boolean,
})
const emit = defineEmits(['prev', 'next', 'switch', 'ended', 'portrait', 'progress', 'controls', 'retry', 'local'])

const rates = [0.5, 0.75, 1, 1.25, 1.5, 2, 3]
const preferencesKey = 'kuaibo:playback-preferences'

function readPreferences() {
  try {
    return JSON.parse(localStorage.getItem(preferencesKey)) || {}
  } catch {
    return {}
  }
}

const saved = readPreferences()
const volume = ref(Number.isFinite(saved.volume) ? Math.max(0, Math.min(saved.volume, 1)) : 1)
const muted = ref(saved.muted === true)
const rate = ref(rates.includes(saved.rate) ? saved.rate : 1)
const root = ref(null)
const video = ref(null)
const ratePicker = ref(null)
const rateButton = ref(null)
const playing = ref(false)
const loading = ref(true)
const needsPlay = ref(false)
const error = ref(null)
const controlsVisible = ref(true)
const rateMenuOpen = ref(false)
const nativeFullscreen = ref(false)
const pageFullscreen = ref(false)
const pipSupported = ref(false)
const pipActive = ref(false)
const duration = ref(0)
const time = ref(0)
const buffered = ref([])
const scrubTime = ref(null)
const previewTime = ref(null)
const resumeNotice = ref(0)
const gestureFeedback = ref(null)
const holding = ref(false)

const shownTime = computed(() => scrubTime.value ?? previewTime.value ?? time.value)
const playedPercent = computed(() => duration.value ? Math.min(shownTime.value / duration.value * 100, 100) : 0)
const fullScreen = computed(() => nativeFullscreen.value || pageFullscreen.value)
const silent = computed(() => muted.value || volume.value === 0)
const label = computed(() => props.title ? `视频播放器 · ${props.title}` : '视频播放器')

let hls
let loadId = 0
let canRequestPlay = false
let started = false
let seekOnLoad = 0
let showResume = false
let lastSample
let portrait
let hideTimer
let progressTimer
let resumeTimer
let feedbackTimer
let holdTimer
let tapTimer
let tapRegion
let touch
let lastTouchUp = -1000
let orientationRequest
let orientationLocked = false

function storePreferences() {
  try {
    localStorage.setItem(preferencesKey, JSON.stringify({
      volume: volume.value,
      muted: muted.value,
      rate: rate.value,
    }))
  } catch {
    // Playback still works when storage is unavailable.
  }
}

function setVolume(value) {
  volume.value = Math.max(0, Math.min(value, 1))
  video.value.volume = volume.value
  if (volume.value > 0) video.value.muted = muted.value = false
  storePreferences()
}

function toggleMute() {
  if (silent.value && volume.value === 0) {
    setVolume(0.75)
    return
  }
  video.value.muted = muted.value = !muted.value
  storePreferences()
}

function setRate(value) {
  rate.value = value
  video.value.defaultPlaybackRate = value
  video.value.playbackRate = holding.value ? 2 : value
  storePreferences()
}

function changeRate(step) {
  const index = rates.indexOf(rate.value)
  const nextRate = rates[index + step]
  if (nextRate) setRate(nextRate)
}

function formatTime(seconds) {
  const total = Math.floor(Math.max(0, seconds || 0))
  const hours = Math.floor(total / 3600)
  const mins = Math.floor(total / 60) % 60
  const secs = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(mins).padStart(2, '0')}:${secs}` : `${mins}:${secs}`
}

function position() {
  const element = video.value
  return seekOnLoad || (!error.value && element?.readyState ? element.currentTime : time.value)
}
defineExpose({ position })

function clampSeek(target) {
  return Math.max(0, Math.min(target, duration.value))
}

function seek(target) {
  if (!duration.value || !video.value.readyState) return
  const next = clampSeek(target)
  video.value.currentTime = next
  time.value = next
}

function seekBy(seconds) {
  if (duration.value) seek(position() + seconds)
}

function updateBuffer() {
  const element = video.value
  const length = duration.value
  if (!element || !length) return

  const ranges = []
  for (let index = 0; index < element.buffered.length; index++) {
    const start = element.buffered.start(index) / length * 100
    const end = Math.min(element.buffered.end(index) / length * 100, 100)
    if (end > start) ranges.push({ left: `${start}%`, width: `${end - start}%` })
  }
  buffered.value = ranges
}

function updateTime() {
  // Clearing src can queue one last timeupdate after Vue has detached the video.
  if (!video.value || error.value) return
  time.value = video.value.currentTime
  updateBuffer()
}

function updateDimensions() {
  const element = video.value
  if (!element?.videoWidth || !element.videoHeight) return
  const vertical = element.videoWidth < element.videoHeight
  if (portrait !== vertical) {
    portrait = vertical
    emit('portrait', vertical)
  }
  lockLandscape()
}

function updateDuration() {
  const element = video.value
  if (!element) return
  duration.value = Number.isFinite(element.duration) ? element.duration : 0
  if (seekOnLoad > 0 && duration.value > 0 && element.readyState > 0) {
    const target = Math.min(seekOnLoad, Math.max(0, duration.value - 0.1))
    seek(target)
    seekOnLoad = 0
    if (showResume && target >= 1) {
      resumeNotice.value = target
      if (started) expireResumeNotice()
    }
    showResume = false
  }
  updateBuffer()
}

function onMetadata() {
  if (!video.value) return
  updateDuration()
  updateDimensions()
  pipSupported.value ||= Boolean(video.value.webkitSupportsPresentationMode?.('picture-in-picture'))
}

function saveProgress() {
  const element = video.value
  if (!started || !element?.readyState || seekOnLoad) return
  const current = element.duration === Infinity ? 0 : element.currentTime
  if (!Number.isFinite(current) || current < 0) return
  if (lastSample?.time === current && lastSample?.duration === duration.value) return

  lastSample = { time: current, duration: duration.value }
  emit('progress', lastSample)
}

function expireResumeNotice() {
  if (!resumeNotice.value) return
  clearTimeout(resumeTimer)
  resumeTimer = setTimeout(() => { resumeNotice.value = 0 }, 6500)
}

function restartVideo() {
  resumeNotice.value = 0
  seek(0)
  attemptPlay()
  showControls()
}

function onPlaying() {
  if (!video.value) return
  const firstPlay = !started
  started = true
  needsPlay.value = false
  loading.value = false
  playing.value = true
  if (firstPlay) expireResumeNotice()
  if (!progressTimer) progressTimer = setInterval(saveProgress, 5000)
  armHide()
}

function stopProgressTimer() {
  clearInterval(progressTimer)
  progressTimer = undefined
}

function onPause() {
  playing.value = false
  loading.value = false
  stopProgressTimer()
  saveProgress()
  showControls()
}

function onEnded() {
  onPause()
  emit('ended')
}

function armHide() {
  clearTimeout(hideTimer)
  if (!controlsVisible.value || !playing.value || error.value) return
  hideTimer = setTimeout(() => {
    const focusedControl = root.value?.querySelector('.player-controls :focus-visible')
    if (!rateMenuOpen.value && scrubTime.value === null && !focusedControl) setControls(false)
  }, 3000)
}

function setControls(visible) {
  if (controlsVisible.value !== visible) {
    controlsVisible.value = visible
    emit('controls', visible)
  }
  armHide()
}

function showControls() {
  setControls(true)
}

function toggleControls() {
  setControls(!controlsVisible.value)
}

function onMouseMotion(event) {
  if (event.pointerType === 'mouse') showControls()
}

async function attemptPlay() {
  if (!canRequestPlay || error.value || !video.value) return
  const id = loadId
  const source = video.value.getAttribute('crossorigin')
  try {
    await video.value.play()
    if (id === loadId) needsPlay.value = false
  } catch (reason) {
    if (id !== loadId || error.value || reason.name === 'AbortError' || video.value?.getAttribute('crossorigin') !== source) return
    loading.value = false
    if (reason.name === 'NotSupportedError') {
      if (retryEmbedded()) return
      showError('此线路的视频格式暂不支持')
      return
    }
    needsPlay.value = true
    showControls()
  }
}

function togglePlay() {
  if (video.value.paused) attemptPlay()
  else video.value.pause()
  showControls()
}

function destroyHls() {
  const instance = hls
  hls = undefined
  instance?.destroy()
}

function showError(message, retryable = true) {
  updateTime()
  saveProgress()
  stopProgressTimer()
  error.value = { message, retryable }
  loading.value = false
  playing.value = false
  needsPlay.value = false
  canRequestPlay = false
  resumeNotice.value = 0
  destroyHls()
  video.value.pause()
  showControls()
}

// An embedded video may play without granting canvas access. Keep native playback working.
function retryEmbedded() {
  if (!video.value || hls || !video.value.hasAttribute('crossorigin')) return false
  const src = video.value.src
  video.value.removeAttribute('crossorigin')
  video.value.src = src
  attemptPlay()
  return true
}

function onNativeError() {
  const mediaError = video.value?.error
  if (hls || error.value || !mediaError || mediaError.code === 1) return
  if (mediaError.code === 4 && retryEmbedded()) return
  const messages = {
    2: '视频加载中断',
    3: '视频解码失败',
    4: '此线路无法播放，可能是地址失效或源站限制了访问',
  }
  showError(messages[mediaError.code] || '此线路暂时无法播放')
}

function playNative(url) {
  if (url.origin !== location.origin) video.value.crossOrigin = 'anonymous'
  video.value.src = url.href
  canRequestPlay = true
  attemptPlay()
}

async function beginPlayback(start, announceResume) {
  const element = video.value
  const id = ++loadId
  stopProgressTimer()
  destroyHls()
  if (element.hasAttribute('src')) {
    element.removeAttribute('src')
    element.load()
  }
  started = false
  lastSample = undefined
  canRequestPlay = false
  seekOnLoad = Number.isFinite(start) && start > 0 ? start : 0
  showResume = announceResume && seekOnLoad > 0
  error.value = null
  resumeNotice.value = 0
  needsPlay.value = false
  loading.value = true
  playing.value = false
  buffered.value = []
  duration.value = 0
  time.value = 0
  element.volume = volume.value
  element.muted = muted.value
  element.defaultPlaybackRate = rate.value
  element.playbackRate = rate.value

  let url
  try {
    url = new URL(props.src, window.location.href)
  } catch {
    showError('视频地址无效', false)
    return
  }
  if (!props.src || !['http:', 'https:'].includes(url.protocol)) {
    showError('视频地址无效', false)
    return
  }
  if (window.location.protocol === 'https:' && url.protocol === 'http:') {
    showError('此线路是 http 地址，当前页面无法播放', false)
    return
  }
  const isHls = /\.m3u8$/i.test(url.pathname)
  if (!isHls) {
    playNative(url)
    return
  }
  const canPlayNative = Boolean(element.canPlayType('application/vnd.apple.mpegurl'))
  let Hls
  try {
    Hls = (await import('hls.js')).default
  } catch {
    if (id !== loadId) return
    if (canPlayNative) playNative(url)
    else showError('HLS 播放组件加载失败，请重试')
    return
  }
  if (id !== loadId) return

  if (!Hls.isSupported()) {
    if (canPlayNative) playNative(url)
    else showError('当前浏览器不支持此线路的 HLS 视频', false)
    return
  }

  const instance = new Hls()
  hls = instance
  instance.on(Hls.Events.MEDIA_ATTACHED, () => {
    if (hls !== instance) return
    canRequestPlay = true
    instance.loadSource(url.href)
  })
  instance.on(Hls.Events.MANIFEST_PARSED, () => {
    if (id === loadId && hls === instance) attemptPlay()
  })
  instance.on(Hls.Events.ERROR, (_, data) => {
    if (id !== loadId || hls !== instance || !data.fatal) return
    if (canPlayNative && String(data.details).startsWith('manifest')) {
      destroyHls()
      playNative(url)
      return
    }
    showError(data.type === Hls.ErrorTypes.NETWORK_ERROR
      ? '视频加载失败，可能是地址失效或源站限制了访问'
      : '此线路的视频暂时无法解码')
  })
  instance.attachMedia(element)
}

function retry() {
  emit('retry')
}

function onWaiting() {
  if (video.value && canRequestPlay && !error.value && !video.value.paused) loading.value = true
}

function closeRateMenu(restoreFocus = false) {
  if (!rateMenuOpen.value) return
  rateMenuOpen.value = false
  if (restoreFocus) rateButton.value?.focus({ preventScroll: true })
  armHide()
}

async function toggleRateMenu() {
  if (rateMenuOpen.value) {
    closeRateMenu()
    return
  }
  rateMenuOpen.value = true
  showControls()
  await nextTick()
  ratePicker.value?.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true })
}

function chooseRate(value) {
  setRate(value)
  closeRateMenu(true)
}

function onOutsidePointer(event) {
  if (!ratePicker.value?.contains(event.target)) closeRateMenu()
}

function onScrub(event) {
  scrubTime.value = Number(event.target.value)
  showControls()
}

function commitScrub(event) {
  seek(Number(event.target.value))
  scrubTime.value = null
  showControls()
}

function cancelScrub() {
  scrubTime.value = null
  armHide()
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement
}

function lockLandscape() {
  const orientation = window.screen.orientation
  if (!nativeFullscreen.value || portrait !== false || !orientation?.lock
      || !window.matchMedia('(pointer: coarse)').matches || orientationRequest || orientationLocked) return

  orientationRequest = orientation.lock('landscape')
    .then(() => {
      orientationLocked = true
      if (!nativeFullscreen.value) unlockLandscape()
    })
    .catch(() => {})
    .finally(() => { orientationRequest = undefined })
}

function unlockLandscape() {
  if (!orientationLocked) return
  orientationLocked = false
  window.screen.orientation?.unlock?.()
}

function onFullscreenChange() {
  nativeFullscreen.value = fullscreenElement() === root.value
  if (nativeFullscreen.value) lockLandscape()
  else unlockLandscape()
  showControls()
}

async function toggleFullscreen() {
  const element = root.value
  try {
    if (pageFullscreen.value) {
      pageFullscreen.value = false
    } else if (fullscreenElement() === element) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen
      await exit?.call(document)
    } else {
      const request = element.requestFullscreen || element.webkitRequestFullscreen
      if (request) await request.call(element)
      else pageFullscreen.value = true
    }
  } catch {
    if (root.value === element && fullscreenElement() !== element) pageFullscreen.value = true
  }
  showControls()
}

async function togglePip() {
  const element = video.value
  try {
    if (document.pictureInPictureElement === element) await document.exitPictureInPicture()
    else if (document.pictureInPictureEnabled && element.requestPictureInPicture) {
      await element.requestPictureInPicture()
    } else if (element.webkitSetPresentationMode) {
      element.webkitSetPresentationMode(pipActive.value ? 'inline' : 'picture-in-picture')
    }
  } catch {
    showFeedback('画中画暂不可用')
  }
}

function updatePip() {
  const element = video.value
  if (!element) return
  pipActive.value = document.pictureInPictureElement === element
    || element.webkitPresentationMode === 'picture-in-picture'
}

function showFeedback(message, region = 'center') {
  clearTimeout(feedbackTimer)
  gestureFeedback.value = { message, region }
  feedbackTimer = setTimeout(() => { gestureFeedback.value = null }, 850)
}

function onTouchStart(event) {
  if (event.pointerType !== 'touch' || !event.isPrimary || error.value) return
  const bounds = event.currentTarget.getBoundingClientRect()
  const fraction = (event.clientX - bounds.left) / bounds.width
  touch = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    width: bounds.width,
    time: position(),
    region: fraction < 1 / 3 ? 'left' : fraction > 2 / 3 ? 'right' : 'center',
    mode: 'tap',
  }
  event.currentTarget.setPointerCapture(event.pointerId)
  holdTimer = setTimeout(() => {
    if (!touch || touch.mode !== 'tap' || video.value.paused) return
    clearTimeout(tapTimer)
    tapTimer = undefined
    touch.mode = 'hold'
    holding.value = true
    video.value.playbackRate = 2
  }, 450)
}

function onTouchMove(event) {
  if (touch?.id !== event.pointerId || touch.mode === 'hold' || touch.mode === 'vertical') return
  const dx = event.clientX - touch.x
  const dy = event.clientY - touch.y
  if (touch.mode === 'tap') {
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return
    clearTimeout(holdTimer)
    clearTimeout(tapTimer)
    tapTimer = undefined
    touch.mode = Math.abs(dx) > Math.abs(dy) && duration.value > 0 ? 'swipe' : 'vertical'
  }
  if (touch.mode === 'swipe') {
    const distance = dx / touch.width * Math.min(duration.value, 120)
    previewTime.value = clampSeek(touch.time + distance)
  }
}

function onTap(region) {
  if (tapTimer && tapRegion === region) {
    clearTimeout(tapTimer)
    tapTimer = undefined
    if (region === 'center') togglePlay()
    else if (duration.value) {
      seekBy(region === 'left' ? -10 : 10)
      showFeedback(region === 'left' ? '快退 10 秒' : '快进 10 秒', region)
    }
    return
  }
  if (tapTimer) {
    clearTimeout(tapTimer)
    toggleControls()
  }
  tapRegion = region
  tapTimer = setTimeout(() => {
    tapTimer = undefined
    toggleControls()
  }, 260)
}

function finishTouch(event, commit) {
  if (touch?.id !== event.pointerId) return
  const { mode, region } = touch
  clearTimeout(holdTimer)
  touch = undefined
  lastTouchUp = performance.now()

  if (mode === 'hold') {
    holding.value = false
    video.value.playbackRate = rate.value
  }
  if (commit && mode === 'swipe' && previewTime.value !== null) seek(previewTime.value)
  if (commit && mode === 'tap') onTap(region)
  previewTime.value = null
  armHide()
}

function onSurfaceClick(event) {
  if (event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents
      || performance.now() - lastTouchUp < 400 || error.value) return
  toggleControls()
}

function onKey(event) {
  const arrow = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
  const timelineArrow = arrow && event.target.matches?.('.timeline input[type="range"]')
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
      || (!timelineArrow && event.target.closest?.('form, input, textarea, select, [contenteditable], [role="textbox"]'))
      || document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [data-player-shortcuts-blocked]')) return

  const key = event.key.toLowerCase()
  if (key === 'escape') {
    if (rateMenuOpen.value) closeRateMenu(true)
    else if (pageFullscreen.value) pageFullscreen.value = false
    else return
    event.preventDefault()
    return
  }
  if (key === ' ' && event.target.closest?.('button, a, [role="button"]')) return
  if (event.repeat && [' ', 'k', 'm', 'f', 'n', 'p'].includes(key)) {
    event.preventDefault()
    return
  }
  if (error.value && !['f', 'n', 'p'].includes(key)) return

  switch (key) {
    case ' ':
    case 'k': togglePlay(); break
    case 'arrowleft':
    case 'arrowright':
      if (!duration.value || !video.value?.readyState) return
      seekBy(key === 'arrowleft' ? -5 : 5)
      if (video.value.paused) attemptPlay()
      break
    case 'j': seekBy(-10); break
    case 'l': seekBy(10); break
    case 'arrowup': setVolume(volume.value + 0.1); break
    case 'arrowdown': setVolume(volume.value - 0.1); break
    case 'm': toggleMute(); break
    case 'f': toggleFullscreen(); break
    case 'n':
      if (!props.hasNext) return
      emit('next')
      break
    case 'p':
      if (!props.hasPrev) return
      emit('prev')
      break
    case '[': changeRate(-1); break
    case ']': changeRate(1); break
    default:
      if (!/^[0-9]$/.test(key) || !duration.value) return
      seek(duration.value * Number(key) / 10)
  }
  event.preventDefault()
  showControls()
}

onMounted(() => {
  const element = video.value
  pipSupported.value = Boolean(
    (document.pictureInPictureEnabled && element.requestPictureInPicture)
    || element.webkitSupportsPresentationMode?.('picture-in-picture'),
  )
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', onOutsidePointer)
  window.addEventListener('pagehide', saveProgress)
  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
  emit('controls', controlsVisible.value)
  beginPlayback(props.start, true)
})

onBeforeUnmount(() => {
  saveProgress()
  stopProgressTimer()
  for (const timer of [hideTimer, resumeTimer, feedbackTimer, holdTimer, tapTimer]) clearTimeout(timer)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('pointerdown', onOutsidePointer)
  window.removeEventListener('pagehide', saveProgress)
  document.removeEventListener('fullscreenchange', onFullscreenChange)
  document.removeEventListener('webkitfullscreenchange', onFullscreenChange)
  nativeFullscreen.value = false
  unlockLandscape()
  loadId++
  destroyHls()
  video.value.pause()
  video.value.removeAttribute('src')
  video.value.load()
})
</script>

<template>
  <section
    ref="root"
    class="media-player"
    :class="{ 'is-fullscreen': fullScreen, 'is-page-fullscreen': pageFullscreen, 'is-immersive': immersive }"
    :aria-label="label"
    tabindex="0"
    @pointerenter="onMouseMotion"
    @pointermove="onMouseMotion"
    @focusin="showControls"
    @focusout="armHide"
  >
    <slot name="local" />
    <video
      ref="video"
      playsinline
      preload="metadata"
      @loadedmetadata="onMetadata"
      @durationchange="updateDuration"
      @resize="updateDimensions"
      @play="playing = true"
      @playing="onPlaying"
      @pause="onPause"
      @ended="onEnded"
      @waiting="onWaiting"
      @progress="updateBuffer"
      @timeupdate="updateTime"
      @error="onNativeError"
      @enterpictureinpicture="updatePip"
      @leavepictureinpicture="updatePip"
      @webkitpresentationmodechanged="updatePip"
    />
    <VideoMasks v-if="video" :video="video" :crop="immersive && !fullScreen" />
    <div
      class="video-surface"
      aria-hidden="true"
      @click="onSurfaceClick"
      @pointerdown="onTouchStart"
      @pointermove="onTouchMove"
      @pointerup="finishTouch($event, true)"
      @pointercancel="finishTouch($event, false)"
      @lostpointercapture="finishTouch($event, false)"
    />

    <div v-if="error" class="player-state" role="alert">
      <div class="error-card">
        <CircleAlert :size="26" />
        <p>{{ error.message }}</p>
        <div class="error-actions">
          <button v-if="error.retryable" type="button" @click="retry">
            <RotateCcw :size="15" /> 重试
          </button>
          <button type="button" @click="$emit('local')">本地播放</button>
          <button v-if="canSwitch" type="button" @click="$emit('switch')">切换线路</button>
        </div>
      </div>
    </div>
    <div v-else-if="loading && !needsPlay" class="player-state" role="status" aria-label="视频加载中">
      <LoaderCircle class="loading-spinner" :size="34" />
    </div>
    <div v-else-if="!playing" class="player-state">
      <button class="start-button" type="button" aria-label="播放" @click="togglePlay">
        <Play :size="26" fill="currentColor" />
      </button>
    </div>

    <div v-if="previewTime !== null" class="gesture-notice" aria-hidden="true">
      {{ formatTime(previewTime) }} <span>/ {{ formatTime(duration) }}</span>
    </div>
    <div v-else-if="holding" class="gesture-notice" aria-hidden="true">
      <FastForward :size="19" /> 2 倍速
    </div>
    <div v-else-if="gestureFeedback" class="gesture-notice" :class="gestureFeedback.region" aria-hidden="true">
      <Rewind v-if="gestureFeedback.region === 'left'" :size="19" />
      <FastForward v-if="gestureFeedback.region === 'right'" :size="19" />
      {{ gestureFeedback.message }}
    </div>

    <div v-if="resumeNotice && !error" class="resume-notice" role="status">
      <span>已从 {{ formatTime(resumeNotice) }} 继续</span>
      <button type="button" @click="restartVideo">从头播放</button>
    </div>

    <div class="player-controls" :class="{
      'controls-hidden': !controlsVisible,
      'hide-when-away': !playing && !error && !rateMenuOpen && scrubTime === null,
    }">
      <div v-if="$slots.overlay" class="player-overlay"><slot name="overlay" /></div>
      <div v-if="!error" class="control-panel">
        <div class="timeline">
          <div class="timeline-track" aria-hidden="true">
            <span v-for="(range, index) in buffered" :key="index" class="buffered" :style="range" />
            <span class="played" :style="{ width: playedPercent + '%' }" />
            <span class="playhead" :style="{ left: playedPercent + '%' }" />
          </div>
          <input
            aria-label="播放进度"
            :aria-valuetext="`${formatTime(shownTime)} / ${formatTime(duration)}`"
            type="range"
            min="0"
            :max="duration || 1"
            step="any"
            :value="shownTime"
            :disabled="!duration"
            @input="onScrub"
            @change="commitScrub"
            @pointercancel="cancelScrub"
            @blur="cancelScrub"
          />
        </div>
        <div class="control-row">
          <div v-if="hasPrev || hasNext" class="episode-control">
            <button type="button" class="control-button" title="上一集 (P)" aria-label="上一集" :disabled="!hasPrev" @click="$emit('prev')"><SkipBack :size="17" /></button>
          </div>
          <button type="button" class="control-button play-control" :title="playing ? '暂停 (K)' : '播放 (K)'" :aria-label="playing ? '暂停' : '播放'" @click="togglePlay">
            <Pause v-if="playing" :size="20" fill="currentColor" />
            <Play v-else :size="20" fill="currentColor" />
          </button>
          <div v-if="hasPrev || hasNext" class="episode-control">
            <button type="button" class="control-button" title="下一集 (N)" aria-label="下一集" :disabled="!hasNext" @click="$emit('next')"><SkipForward :size="17" /></button>
          </div>
          <span class="time-readout">
            {{ formatTime(shownTime) }} <span>/ {{ duration ? formatTime(duration) : '–:––' }}</span>
          </span>
          <div class="volume-control">
            <button type="button" class="control-button" :title="silent ? '取消静音 (M)' : '静音 (M)'" :aria-label="silent ? '取消静音' : '静音'" @click="toggleMute">
              <VolumeX v-if="silent" :size="19" />
              <Volume2 v-else :size="19" />
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              :value="muted ? 0 : volume"
              aria-label="音量"
              @input="setVolume(Number($event.target.value))"
            />
          </div>
          <div class="control-spacer"></div>
          <div ref="ratePicker" class="rate-picker">
            <button ref="rateButton" type="button" class="control-button rate-button" title="播放速度" :aria-label="`播放速度 ${rate} 倍`" :aria-expanded="rateMenuOpen" @click="toggleRateMenu">
              {{ rate }}×
            </button>
            <div v-if="rateMenuOpen" class="rate-menu" role="group" aria-label="播放速度">
              <button v-for="option in rates" :key="option" type="button" :aria-pressed="rate === option" @click="chooseRate(option)">
                {{ option }}×
              </button>
            </div>
          </div>
          <button v-if="pipSupported" type="button" class="control-button" :title="pipActive ? '退出画中画' : '画中画'" :aria-label="pipActive ? '退出画中画' : '画中画'" :aria-pressed="pipActive" @click="togglePip">
            <PictureInPicture2 :size="18" />
          </button>
          <button type="button" class="control-button" :title="fullScreen ? '退出全屏 (F)' : '全屏 (F)'" :aria-label="fullScreen ? '退出全屏' : '全屏'" @click="toggleFullscreen">
            <Minimize v-if="fullScreen" :size="19" />
            <Maximize v-else :size="19" />
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.media-player {
  --player-accent: var(--accent, #53e4b3);
  position: relative;
  container-type: size;
  isolation: isolate;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color: #fff;
  background: #060707;
  font-variant-numeric: tabular-nums;
  -webkit-tap-highlight-color: transparent;
}

.media-player.is-page-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 100;
}

.media-player:focus-visible {
  outline: 2px solid var(--player-accent);
  outline-offset: -2px;
}

.media-player video,
.video-surface {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.media-player video { object-fit: contain; }
.media-player.is-immersive:not(.is-fullscreen) video { object-fit: cover; }
.video-surface { touch-action: pan-y pinch-zoom; }

.player-state {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 10px 12px clamp(46px, 14%, 68px);
  pointer-events: none;
}

.start-button {
  display: grid;
  place-items: center;
  inline-size: clamp(54px, 12vw, 72px);
  aspect-ratio: 1;
  border: 1px solid #ffffff4d;
  border-radius: 50%;
  color: #fff;
  background: #111716cc;
  box-shadow: 0 5px 30px #0007;
  backdrop-filter: blur(12px);
  cursor: pointer;
  pointer-events: auto;
}

.start-button svg { margin-inline-start: 3px; }
.start-button:hover { color: var(--player-accent); }
.loading-spinner { color: var(--player-accent); animation: player-spin 0.85s linear infinite; }
@keyframes player-spin { to { transform: rotate(360deg); } }

.error-card {
  display: grid;
  justify-items: center;
  gap: 10px;
  max-width: 420px;
  padding: 16px 22px;
  border: 1px solid #ffffff1f;
  border-radius: 16px;
  background: #141918eb;
  text-align: center;
  pointer-events: auto;
}

.error-card > svg { color: var(--player-accent); }
.error-card p { margin: 0; font-size: 14px; line-height: 1.45; }
.error-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.error-actions button,
.resume-notice button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 0;
  border-radius: 8px;
  padding: 8px 12px;
  color: var(--player-accent);
  background: #ffffff10;
  font: inherit;
  cursor: pointer;
}

.error-actions button:hover, .resume-notice button:hover { background: #ffffff22; }

.resume-notice {
  position: absolute;
  z-index: 1;
  top: max(12px, env(safe-area-inset-top));
  left: 50%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 5px 5px 5px 12px;
  border: 1px solid #ffffff24;
  border-radius: 10px;
  background: #0e1413e8;
  font-size: 12px;
  line-height: 1.25;
  transform: translateX(-50%);
  white-space: nowrap;
  backdrop-filter: blur(9px);
}

.gesture-notice {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 80%;
  padding: 11px 15px;
  border-radius: 12px;
  color: #fff;
  background: #0c1110e8;
  font-size: 15px;
  transform: translate(-50%, -50%);
  pointer-events: none;
  white-space: nowrap;
}

.gesture-notice span { color: #b9c3c0; }
.gesture-notice.left { left: 22%; }
.gesture-notice.right { left: 78%; }
.gesture-notice svg { color: var(--player-accent); }

.player-controls {
  position: absolute;
  inset: auto 0 0;
  z-index: 2;
  padding: 32px 14px 8px;
  background: linear-gradient(0deg, #060807f5, #060807ba 56%, transparent);
  opacity: 1;
  visibility: visible;
  transition: opacity 200ms ease, visibility 200ms;
  pointer-events: none;
}

.is-immersive .player-controls,
.is-fullscreen .player-controls {
  padding-right: max(14px, env(safe-area-inset-right));
  padding-bottom: max(8px, env(safe-area-inset-bottom));
  padding-left: max(14px, env(safe-area-inset-left));
}

.player-overlay, .control-panel { pointer-events: auto; }
.player-overlay { margin: 0 2px 6px; }
.controls-hidden { opacity: 0; visibility: hidden; }
.controls-hidden .player-overlay, .controls-hidden .control-panel { pointer-events: none; }
@media (hover: hover) and (pointer: fine) {
  .media-player:not(:hover, :focus-visible, :has(:focus-visible), :has(:active)) > .hide-when-away {
    opacity: 0;
    visibility: hidden;
  }
}

.timeline {
  position: relative;
  display: flex;
  align-items: center;
  height: 24px;
  margin-inline: 6px;
}

.timeline-track {
  position: absolute;
  inset-inline: 0;
  height: 4px;
  border-radius: 999px;
  background: #ffffff37;
  pointer-events: none;
}

.buffered,
.played {
  position: absolute;
  inset-block: 0;
  border-radius: inherit;
}

.buffered { background: #ffffff56; }
.played { left: 0; background: var(--player-accent); }
.playhead {
  position: absolute;
  top: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--player-accent);
  box-shadow: 0 0 9px #53e4b353;
  transform: translate(-50%, -50%);
  transition: scale 120ms ease;
}

.timeline:has(input:disabled) .playhead { display: none; }
.timeline:hover .playhead, .timeline:focus-within .playhead { scale: 1.25; }
.timeline input {
  position: relative;
  width: calc(100% + 10px);
  height: 100%;
  margin: 0 -5px;
  opacity: 0;
  cursor: pointer;
  touch-action: none;
}

.timeline input:disabled { cursor: default; }
.timeline:has(input:focus-visible) {
  outline: 2px solid var(--player-accent);
  outline-offset: 1px;
  border-radius: 6px;
}

.control-row {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 2px;
}

.control-button {
  display: inline-grid;
  place-items: center;
  width: 36px;
  min-width: 0;
  height: 36px;
  border: 0;
  border-radius: 8px;
  padding: 0;
  color: #fff;
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.control-button:hover, .control-button[aria-pressed="true"] { color: var(--player-accent); background: #ffffff16; }
.control-button:disabled { opacity: 0.32; cursor: default; }
.control-button:disabled:hover { color: #fff; background: transparent; }
.media-player button:focus-visible { outline: 2px solid var(--player-accent); outline-offset: -2px; }
.play-control { color: var(--player-accent); }
.episode-control { display: flex; }
.time-readout {
  margin-inline: 4px 6px;
  color: #fff;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
}

.time-readout span { color: #bfc7c5; }
.volume-control { display: flex; align-items: center; }
.volume-control input {
  width: clamp(34px, 8vw, 70px);
  margin-inline: 0 4px;
  accent-color: var(--player-accent);
  cursor: pointer;
}

.control-spacer { flex: 1; }
.rate-picker { position: relative; }
.rate-button { width: 42px; font-size: 13px; font-weight: 650; }
.rate-menu {
  position: absolute;
  right: 0;
  bottom: calc(100% + 12px);
  display: grid;
  min-width: 74px;
  max-height: min(52vh, 228px);
  max-height: min(max(48px, calc(100cqh - 68px)), 228px);
  overflow: auto;
  padding: 5px;
  border: 1px solid #ffffff21;
  border-radius: 11px;
  background: #0e1413f7;
  box-shadow: 0 10px 26px #0009;
}

.rate-menu button {
  border: 0;
  border-radius: 6px;
  padding: 7px;
  color: #fff;
  background: transparent;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.rate-menu button:hover, .rate-menu button[aria-pressed="true"] {
  color: var(--player-accent);
  background: #53e4b319;
}

@media (pointer: coarse), (max-width: 520px), (max-height: 540px) and (orientation: landscape) {
  .volume-control { display: none; }
  .player-controls { padding-inline: 8px; }
  .control-row { gap: 0; }
  .control-button { height: 40px; }
  .time-readout { font-size: 11px; margin-inline: 3px; }
  .timeline { height: 26px; }
  .rate-menu button { min-height: 31px; }
}

@media (max-width: 350px) {
  .control-button { width: 31px; }
  .rate-button { width: 37px; }
}

@media (prefers-reduced-motion: reduce) {
  .player-controls, .playhead { transition: none; }
  .loading-spinner { animation-duration: 1.5s; }
}
</style>
