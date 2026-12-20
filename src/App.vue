<script setup>
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search, History, X, ArrowRight, Clock3 } from 'lucide-vue-next'
import { storageWarning, playTarget, searches, searchWarning, keywords, demo } from './state.js'
import { mediaUrl } from './media.js'

const baseMark = import.meta.env.BASE_URL + 'kuaibo.png'
const route = useRoute()
const router = useRouter()
const input = ref(null)
const opened = ref(false)
const recentBox = ref(null)
function showRecent() {
  opened.value = true
  searches()
}
function outside(event) {
  if (!recentBox.value?.contains(event.target)) opened.value = false
}
function repeat(term) {
  word.value = term
  submit()
}
function hideRecent() {
  if (window.confirm('清空最近搜索列表？此操作只移除列表中的记录。')) searches('DELETE')
}
const word = ref('')
const warning = ref('')
watch(() => route.fullPath, () => {
  word.value = route.path === '/search' && typeof route.query.wd === 'string' ? route.query.wd : ''
  warning.value = ''
}, { immediate: true })
function submit() {
  const text = word.value.trim()
  if (!text) return input.value.focus()
  const url = mediaUrl(text)
  if (!url && /https?:\/\//i.test(text)) {
    warning.value = '请粘贴以 .m3u8 或 .mp4 结尾的视频地址'
    return
  }
  if (!url && text.length > 100) {
    warning.value = '片名请控制在 100 字内'
    return
  }
  opened.value = false
  input.value.blur()
  if (!url) searches('POST', text)
  router.push(url ? playTarget({ url }) : { path: '/search', query: { wd: text } })
}
function onPaste(event) {
  const url = mediaUrl(event.clipboardData?.getData('text/plain').trim())
  if (!url) return
  event.preventDefault()
  word.value = url
  submit()
}
function clear() {
  word.value = warning.value = ''
  nextTick(() => input.value.focus())
}
function focusSearch(e) {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]')) return
  e.preventDefault()
  input.value?.focus()
}
onMounted(() => {
  window.addEventListener('keydown', focusSearch)
  document.addEventListener('pointerdown', outside)
})
onUnmounted(() => {
  window.removeEventListener('keydown', focusSearch)
  document.removeEventListener('pointerdown', outside)
})
</script>

<template>
  <header v-if="route.path !== '/mini'" class="mast" :class="{ 'play-mast': route.path === '/play' }">
    <div class="wrap nav">
      <RouterLink to="/" class="logo" aria-label="果播首页">
        <img :src="baseMark" alt="" width="36" height="36" />果播
      </RouterLink>
      <form ref="recentBox" class="searchbar" @keydown.esc="opened = false" @focusout="!$event.currentTarget.contains($event.relatedTarget) && (opened = false)" role="search" @submit.prevent="submit">
        <Search :size="20" />
        <input ref="input" v-model="word" maxlength="8192" placeholder="搜索片名或粘贴视频链接" aria-label="搜索片名或粘贴视频链接" enterkeyhint="search" autocomplete="off" @paste="onPaste" @input="warning = ''" @focus="showRecent" @click="opened || showRecent()" />
        <template v-if="word">
          <button type="button" class="icon-btn" aria-label="清空搜索" @click="clear"><X :size="16" /></button>
          <button class="go-search" aria-label="搜索或播放"><ArrowRight :size="19" /></button>
        </template>
        <kbd v-else>/</kbd>
        <span v-if="warning" role="alert" class="input-warning">{{ warning }}</span>
        <div v-else-if="opened" class="recent-search" @mousedown.prevent>
          <div class="section-heading">
            <strong>最近搜索</strong>
            <button v-if="keywords.length" type="button" class="text-link" @click="hideRecent">清空列表</button>
          </div>
          <div v-for="term in keywords" :key="term" class="word-row">
            <button type="button" @click="repeat(term)"><Clock3 :size="15" />{{ term }}</button>
            <button type="button" class="icon-btn" :aria-label="'移除搜索 ' + term" @click="searches('DELETE', term)"><X :size="16" /></button>
          </div>
          <p v-if="!keywords.length" class="hint">暂无搜索记录</p>
          <p class="privacy">{{ demo ? '示例剧库不保存搜索记录。' : '使用线上剧库时，搜索词会发送至黄果查询。果播服务不保存搜索记录。' }}</p>
        </div>
      </form>
      <nav>
        <RouterLink to="/history" aria-label="观看历史" title="观看历史"><History :size="20" /><span>观看历史</span></RouterLink>
      </nav>
    </div>
  </header>
  <main class="wrap">
    <p v-if="storageWarning" role="alert" class="warn">{{ storageWarning }}</p>
    <p v-if="searchWarning" role="alert" class="warn">{{ searchWarning }}</p>
    <RouterView v-slot="{ Component }">
      <KeepAlive include="Home"><component :is="Component" :key="route.path" /></KeepAlive>
    </RouterView>
  </main>
</template>
