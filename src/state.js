import { computed, ref, watch } from 'vue'
import { keepRecent, mediaKey, mediaUrl } from './media.js'

function storedList(name) {
  const key = 'kuaibo:' + name
  let entries
  try { entries = JSON.parse(localStorage.getItem(key)) } catch { /* Private browsing */ }
  const state = ref(Array.isArray(entries) ? entries.filter(Boolean) : [])
  watch(state, value => {
    try { localStorage.setItem(key, JSON.stringify(value)) }
    catch { storageWarning.value = '当前浏览器未能保存数据，关闭页面后设置可能丢失。' }
  }, { deep: true, flush: 'sync' })
  return state
}
export const storageWarning = ref('')
const records = storedList('history')
export const adultConfirmed = ref(false)
export const scope = ref('general')
export const recent = computed(() => records.value.filter(item =>
  item.url || (item.src && (item.scope !== 'adult' || adultConfirmed.value))))
export const searchWarning = ref('')
export const keywords = ref([])
export const demo = ref(false)

export async function query(path, params = {}, signal, body, method = body ? 'POST' : 'GET') {
  const url = import.meta.env.BASE_URL + 'api/' + path + '?' + new URLSearchParams(params)
  let response
  try {
    response = await fetch(url, {
      signal, mode: 'same-origin', redirect: 'error', cache: 'no-store', method,
      headers: {
        'X-Kuaibo-Client': /\/mini\/?$/.test(location.pathname) ? 'mini' : 'web',
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body ? JSON.stringify(body) : undefined,
      keepalive: path === 'searches' && method !== 'GET',
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw Error('连不上果播服务，请检查网络后重试')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const error = Error(data?.error || '剧库服务暂时不可用')
    error.status = response.status
    throw error
  }
  return data
}

// Keep reads and writes ordered when a search is submitted immediately after focus.
let pending = Promise.resolve()
export function searches(method = 'GET', keyword) {
  if (method === 'GET') keywords.value = []
  pending = pending.then(() => syncSearches(method, keyword))
  return pending
}

async function syncSearches(method, keyword) {
  try {
    const data = await query('searches', {}, null, method === 'GET' ? undefined : { keyword }, method)
    keywords.value = data.recent
    demo.value = data.demo === true
    searchWarning.value = ''
  } catch {
    keywords.value = []
    searchWarning.value = method === 'POST' ? '本次搜索记录保存失败' : '最近搜索暂时不可用'
  }
}

export function saveProgress(record) {
  if (!Number.isFinite(record.time) || record.time < 0) return
  records.value = keepRecent(records.value, { ...record, updated: Date.now() })
}
export function clearHistory() {
  records.value = []
}
export function forget(record) {
  records.value = records.value.filter(r => mediaKey(r) !== mediaKey(record))
}

// One in-app navigation can start direct playback. A copied URL must ask again.
let directIntent
export function playTarget(item) {
  if (item.url) {
    directIntent = mediaUrl(item.url)
    return { path: '/play', query: { url: item.url } }
  }
  return { path: '/play', query: { id: item.id, scope: item.scope } }
}
export function takeIntent(url) {
  const ok = !!url && directIntent === url
  directIntent = null
  return ok
}
