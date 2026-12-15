<script setup>
import { onActivated, onDeactivated, onUnmounted, ref, watch } from 'vue'
import { ChevronRight, ChevronDown, LoaderCircle } from 'lucide-vue-next'
import { useRoute } from 'vue-router'
import { adultConfirmed, query, recent, scope } from './state.js'
import { mediaKey } from './media.js'
import Poster from './Poster.vue'

const props = defineProps({ search: Boolean })
const route = useRoute()
const word = ref('')
const genre = ref('')
const genres = ref([])
const expanded = ref(false)
const sort = ref('')
const items = ref([])
const total = ref(0)
const error = ref('')
const more = ref(false)
const loading = ref(false)
const end = ref(null)
const age = ref(null)
let page = 0
let controller
let observer

function selectScope(value) {
  if (value === 'adult' && !adultConfirmed.value) return age.value.showModal()
  scope.value = value
}
function confirm() {
  adultConfirmed.value = true
  age.value.close()
  selectScope('adult')
}
async function nextPage() {
  if (loading.value || !more.value) return
  const signal = (controller = new AbortController()).signal
  loading.value = true
  error.value = ''
  try {
    const params = { page: page + 1, scope: scope.value }
    if (word.value) params.q = word.value
    if (genre.value) params.genre = genre.value
    if (sort.value) params.sort = sort.value
    const data = await query('catalog', params, signal)
    if (signal.aborted) return
    if (!page) {
      total.value = data.total
      genres.value = data.genres
    }
    const ids = new Set(items.value.map(i => i.id))
    items.value.push(...data.items.filter(i => !ids.has(i.id)))
    more.value = ++page < data.pages
  } catch (e) { if (!signal.aborted) error.value = e.message }
  finally { if (!signal.aborted) loading.value = false }
}

let previous
watch(() => [route.path, route.query.wd, scope.value, genre.value, sort.value], ([path, wd, area]) => {
  if (path !== (props.search ? '/search' : '/')) return
  const next = props.search && typeof wd === 'string' ? wd.trim() : ''
  if (next !== word.value || previous?.area !== area) {
    genre.value = ''
    expanded.value = false
    genres.value = []
  }
  word.value = next
  const key = JSON.stringify([area, next, genre.value, sort.value])
  if (previous?.key === key) return
  previous = { area, key }
  controller?.abort()
  page = total.value = 0
  items.value = []
  loading.value = false
  more.value = true
  if (props.search && (!next || /https?:\/\//i.test(next))) {
    error.value = '请在顶部输入片名搜索'
    more.value = false
  } else nextPage()
}, { immediate: true })

onActivated(() => {
  observer = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !error.value) nextPage()
  }, { rootMargin: '160px' })
  if (end.value) observer.observe(end.value)
})
watch(end, (el, old) => {
  if (old) observer?.unobserve(old)
  if (el) observer?.observe(el)
})
onDeactivated(() => { observer?.disconnect(); observer = null })
onUnmounted(() => controller?.abort())
</script>

<template>
  <div class="page home">
    <section v-if="!search && recent.length" class="continue">
      <div class="section-heading"><h2>继续观看</h2><RouterLink to="/history">全部历史 <ChevronRight :size="16" /></RouterLink></div>
      <div class="scroller"><Poster v-for="r of recent.slice(0,12)" :key="mediaKey(r)" :item="r" history /></div>
    </section>
    <div class="section-heading">
      <h1 v-if="search">搜索结果 <span>“{{ word }}”</span></h1>
      <h1 v-else>剧库</h1>
      <small v-if="total">{{ total.toLocaleString('zh-CN') }} 部</small>
    </div>
    <div class="feeds" role="group" aria-label="剧库分区">
      <button :aria-pressed="scope === 'general'" @click="selectScope('general')">大众剧场</button>
      <button :aria-pressed="scope === 'adult'" @click="selectScope('adult')">18+ 专区</button>
      <button class="sort" :aria-pressed="sort === 'recent'" @click="sort = sort ? '' : 'recent'">最近更新</button>
    </div>
    <dialog ref="age" class="age">
      <h2>仅限年满 18 岁的用户</h2>
      <p>确认年龄后才能浏览和搜索此分区。</p>
      <div class="actions"><button class="minor" @click="age.close()">取消</button>
        <button class="primary" @click="confirm">我已满 18 岁</button></div>
    </dialog>
    <div v-if="genres.length" class="categories" role="group" aria-label="题材">
      <button :aria-pressed="!genre" @click="genre = ''">全部</button>
      <button v-for="g of expanded ? genres : genres.slice(0,10)" :key="g" :aria-pressed="genre === g" @click="genre = g">{{ g }}</button>
      <button v-if="genre && !expanded && !genres.slice(0,10).includes(genre)" aria-pressed="true" @click="genre = ''">{{ genre }}</button>
      <button v-if="genres.length > 10" class="expand" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起' : '更多题材' }} <ChevronDown :size="14" /></button>
    </div>
    <div class="wall">
      <Poster v-for="item in items" :key="item.id" :item="item" />
    </div>
    <div v-if="error" class="notice" role="alert">{{ error }}<button v-if="more" class="minor" @click="nextPage">重试</button></div>
    <div v-else-if="loading" class="notice" role="status"><LoaderCircle class="spin" />正在读取剧库…</div>
    <div v-else-if="more" ref="end" class="notice"><button class="minor" @click="nextPage">加载更多</button></div>
    <div v-else-if="!items.length" class="notice">当前分区没有找到相关影片</div>
    <div v-else class="notice">已显示全部影片</div>
  </div>
</template>
