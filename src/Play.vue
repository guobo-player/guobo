<script setup>
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ListVideo, LoaderCircle, Play, ShieldCheck, X } from 'lucide-vue-next'
import { adultConfirmed, query, recent, takeIntent, saveProgress } from './state.js'
import { mediaUrl, mediaKey, resumeAt } from './media.js'
import MediaPlayer from './MediaPlayer.vue'

const route = useRoute()
const router = useRouter()
const mini = route.path === '/mini'
const localDialog = ref(null)
const playError = ref('')
const copyStatus = ref('')
let lookup
let tg
function closeMini() {
  if (tg?.initData) tg.close()
  else router.replace('/')
}
onMounted(() => {
  if (!mini || !window.location.hash.includes('tgWebApp')) return
  const script = document.createElement('script')
  script.src = 'https://telegram.org/js/telegram-web-app.js'
  script.onload = () => {
    if (!player.value && route.path !== '/mini') return
    tg = window.Telegram?.WebApp
    tg?.ready()
    tg?.expand()
    tg?.BackButton?.onClick(closeMini)
    tg?.BackButton?.show()
  }
  document.head.append(script)
})
const player = ref(null)
const sheet = ref(null)
const portrait = ref(false)
const controls = ref(true)
const small = matchMedia('(max-width: 700px) and (orientation: portrait)')
const landscape = matchMedia('(max-height: 540px) and (orientation: landscape)')
const compact = ref(small.matches)
const sideways = ref(landscape.matches)
const immersive = computed(() => sideways.value || (portrait.value && compact.value))
function resize() {
  compact.value = small.matches
  sideways.value = landscape.matches
  if (!immersive.value) sheet.value?.close?.()
}
small.addEventListener('change', resize)
landscape.addEventListener('change', resize)

const movie = shallowRef(null)
const current = shallowRef(null)
const confirmation = ref(null)
const error = ref('')
const busy = ref(false)
const episodes = computed(() => movie.value.lines[current.value.line].episodes)
const caption = computed(() => [movie.value.year, movie.value.area, movie.value.category, movie.value.remark].filter(Boolean).join(' · '))
let request
let serial = 0

function back() {
  if (mini) return closeMini()
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
async function choose(line, ep, start = 0) {
  sheet.value?.close?.()
  lookup?.abort()
  const signal = (lookup = new AbortController()).signal
  const { src, id, scope, title, poster, url, lines } = movie.value
  if (lines[line].firstOnly && lines[line].episodes[ep].number !== 1) line = 0
  const episode = lines[line].episodes[ep]
  const number = episode.number
  const record = { src, id, scope, title, poster, url, line, ep, number, episodeName: episode.name }
  const key = ++serial
  current.value = {
    line, ep, start, number, url, key,
    save: progress => saveProgress({ ...record, ...progress }),
  }
  playError.value = copyStatus.value = ''
  controls.value = true
  if (url) return
  router.replace({ path: route.path, query: { id, scope, line: line + 1, ep: number } }).then(() => {
    if (!signal.aborted) document.title = title + (mini ? ' · 果播快搜' : ' · 果播')
  })
  try {
    const result = await query('playback', { id, scope, number, line: lines[line].backup ? 1 : line + 1 }, signal, {
      backup: !!lines[line].backup,
    })
    if (signal.aborted) return
    if (result.previewOnly) throw Error('此页只有作品介绍，暂无可播放的分集')
    if (!mediaUrl(result.url)) throw Error('本集暂无可播地址')
    if (lines.length === 1 || lines[1].backup) {
      const next = [lines[0]]
      if (result.hasBackup || lines[line].backup) next.push({ ...lines[0], name: '备用线路', backup: true })
      movie.value = { ...movie.value, lines: next }
    }
    current.value = { ...current.value, url: result.url }
  } catch (e) {
    if (signal.aborted) return
    playError.value = e.message
  }
}
function retry() {
  choose(current.value.line, current.value.ep, player.value?.position() || current.value.start)
}
function changeLine(line = (current.value.line + 1) % movie.value.lines.length) {
  if (line === current.value.line) return
  choose(line, current.value.ep, player.value?.position() || current.value.start)
}
function move(delta) {
  const next = current.value.ep + delta
  if (next >= 0 && next < episodes.value.length) choose(movie.value.lines[current.value.line].backup ? 0 : current.value.line, next)
}
function showLocal() {
  copyStatus.value = ''
  localDialog.value.showModal()
}
async function copyAddress() {
  try {
    await navigator.clipboard.writeText(current.value.url)
    copyStatus.value = '地址已复制，请在本地播放器中选择“打开网络串流”并粘贴。'
  } catch {
    copyStatus.value = '当前环境不支持复制，请长按下方地址手动复制。'
  }
}
function playlist() {
  const content = '#EXTM3U\n' + current.value.url + '\n'
  const url = URL.createObjectURL(new Blob([content], { type: 'audio/x-mpegurl' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'guobo-' + (current.value.number || 1) + '.m3u'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

async function open(confirmed = false) {
  lookup?.abort()
  request?.abort()
  const signal = (request = new AbortController()).signal
  const { url, src, id, ep, line } = route.query
  const scope = !mini && route.query.scope === 'adult' ? 'adult' : 'general'
  movie.value = current.value = confirmation.value = null
  portrait.value = false
  error.value = ''
  busy.value = true
  try {
    if (url !== undefined && !mini) {
      const direct = mediaUrl(url)
      if (!direct) throw Error('请使用有效的 MP4 或 M3U8 视频地址')
      const address = new URL(direct)
      if (!confirmed && !takeIntent(direct)) {
        confirmation.value = { text: '即将播放来自 ' + address.host + ' 的视频', button: '播放' }
        return
      }
      let title = address.pathname.split('/').pop()
      try { title = decodeURIComponent(title) } catch { /* keep original filename */ }
      movie.value = { url: direct, title, lines: [{ episodes: [{ name: '', url: direct }] }] }
    } else {
      if (typeof id !== 'string' || !id) throw Error('播放链接缺少作品编号')
      if (scope === 'adult' && !adultConfirmed.value) {
        if (!confirmed) {
          confirmation.value = { text: '此作品仅限年满 18 岁的用户观看', button: '我已满 18 岁' }
          return
        }
        adultConfirmed.value = true
      }
      const result = await query('detail', { id, scope }, signal)
      if (signal.aborted) return
      if (src && src !== result.src) throw Error('此链接来自其他片源，请在当前剧库重新搜索')
      movie.value = result
    }
    const work = movie.value
    document.title = work.title + (mini ? ' · 果播快搜' : ' · 果播')
    if (work.lines.length) {
      const record = recent.value.find(row => mediaKey(row) === mediaKey(work))
      const position = resumeAt(work.lines, record, line, ep, work.first)
      choose(position.line, position.ep, position.start)
    }
  } catch (e) {
    if (!signal.aborted) error.value = e.message
  } finally {
    if (!signal.aborted) busy.value = false
  }
}

watch([() => route.query.id, () => route.query.url, () => route.query.scope === 'adult'], () => open(), { immediate: true })
onBeforeUnmount(() => {
  request?.abort()
  lookup?.abort()
  tg?.BackButton?.offClick(closeMini)
  small.removeEventListener('change', resize)
  landscape.removeEventListener('change', resize)
})
</script>

<template>
  <div v-if="busy" class="notice"><LoaderCircle class="spin" />正在读取影片…</div>
  <div v-else-if="confirmation || error" class="empty compact">
    <ShieldCheck v-if="confirmation" :size="50" :stroke-width="1.5" />
    <h2>{{ error || confirmation.text }}</h2>
    <div class="actions">
      <button class="minor" @click="back">返回</button>
      <button class="primary" @click="open(!!confirmation)"><Play :size="16" fill="currentColor" />{{ confirmation?.button || '重试' }}</button>
    </div>
  </div>
  <div v-else-if="movie" class="play-shell" :class="{ immersive: current && immersive, direct: movie.url }">
    <button class="text-link return" @click="back"><ArrowLeft :size="18" />返回</button>
    <div class="theater">
      <div v-if="current" class="stage">
        <div v-if="!current.url" class="notice" role="status">
          <template v-if="playError">
            <p>{{ playError }}</p>
            <button class="minor" @click="retry">重试</button>
          </template>
          <template v-else><LoaderCircle class="spin" /> 正在获取本集播放地址…</template>
          <button v-if="immersive" class="minor" @click="sheet.showModal()">选集</button>
        </div>
        <MediaPlayer v-else ref="player" :key="current.key" :src="current.url" :title="movie.title" :start="current.start"
          :has-prev="current.ep > 0" :has-next="current.ep + 1 < episodes.length"
          :can-switch="movie.lines.some((l, i) => i > 0 && (!l.firstOnly || current.number === 1))" :immersive="portrait && compact"
          @portrait="portrait = $event" @controls="controls = $event" @progress="current.save"
          @prev="move(-1)" @next="move(1)" @ended="move(1)" @switch="changeLine()" @retry="retry" @local="showLocal">
          <template #local>
            <dialog ref="localDialog" class="age local-dialog">
              <h2>用本地播放器打开</h2>
              <p>仅适用于已取得播放地址的这一集。请用支持网络串流的播放器打开，临时地址可能过期，请勿转发。</p>
              <div class="actions">
                <button class="primary" @click="copyAddress">复制播放地址</button>
                <button class="minor" @click="playlist">下载 M3U 播放列表</button>
                <button class="minor" @click="localDialog.close()">关闭</button>
              </div>
              <p v-if="copyStatus" role="status">{{ copyStatus }}</p>
              <input v-if="copyStatus.includes('手动')" readonly aria-label="本集播放地址" :value="current.url" @focus="$event.target.select()" />
            </dialog>
          </template>
          <template v-if="immersive && !movie.url" #overlay>
            <div class="overlay-title"><b>{{ movie.title }}</b><button class="minor" @click="showLocal">本地播放</button>
              <button class="minor" @click="sheet.showModal()"><ListVideo :size="19" />选集</button>
            </div>
          </template>
        </MediaPlayer>
        <button v-show="controls" class="float-back" aria-label="返回上一页" @click="back"><ArrowLeft /></button>
      </div>
      <div v-else class="notice unavailable">此片在这个源没有可直接播放的线路<button class="minor" @click="back">返回</button></div>
      <component v-if="!movie.url" :is="current && immersive ? 'dialog' : 'aside'" ref="sheet" class="episode-drawer" @click.self="immersive && sheet.close()">
        <div class="drawer-content">
          <div class="section-heading">
            <h1>{{ movie.title }}</h1>
            <button v-if="immersive" class="icon-btn" aria-label="关闭选集" @click="sheet.close()"><X /></button>
          </div>
          <p class="hint">{{ caption }}</p>
          <template v-if="current">
            <div v-if="current.url" class="local-actions"><button class="text-link" @click="showLocal">用本地播放器打开</button></div>
            <h2>线路</h2>
            <div class="choices">
              <button v-for="(l, i) of movie.lines" v-show="!l.firstOnly || current.number === 1" :key="i" :aria-pressed="current.line === i" @click="changeLine(i)">{{ l.name }}</button>
            </div>
            <h2>选集 <small>共 {{ episodes.length }} 集</small></h2>
            <div class="choices">
              <button v-for="(e, i) of episodes" :key="i" :aria-pressed="current.ep === i" @click="i !== current.ep ? choose(movie.lines[current.line].backup ? 0 : current.line, i) : sheet.close?.()">{{ e.name }}</button>
            </div>
          </template>
        </div>
      </component>
    </div>
    <section v-if="!movie.url" class="description">
      <h2>简介</h2>
      <p v-if="movie.director">导演　{{ movie.director }}</p>
      <p v-if="movie.actors">主演　{{ movie.actors }}</p>
      <p>{{ movie.description || '暂无简介' }}</p>
    </section>
  </div>
</template>
