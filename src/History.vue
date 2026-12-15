<script setup>
import { History, Trash2, X } from 'lucide-vue-next'
import Poster from './Poster.vue'
import { recent, forget, clearHistory } from './state.js'
import { mediaKey } from './media.js'
function clearAll() {
  if (window.confirm('清空这台设备上的所有观看历史和播放进度？')) clearHistory()
}
</script>

<template>
  <section class="page">
    <div class="section-heading"><h1>观看历史</h1><button v-if="recent.length" class="minor" @click="clearAll"><Trash2 :size="16" />清空历史</button></div>
    <p class="subtle">观看记录和进度仅保存在当前浏览器，最多保留 200 条。</p>
    <div v-if="recent.length" class="wall">
      <div v-for="r of recent" :key="mediaKey(r)" class="history-entry">
        <Poster :item="r" history />
        <button class="remove" :aria-label="'移除' + r.title" @click="forget(r)"><X :size="16" /></button>
      </div>
    </div>
    <div v-else class="empty compact">
      <History :size="54" :stroke-width="1.4" /><h2>还没有观看记录</h2>
      <RouterLink class="minor" to="/">返回首页</RouterLink>
    </div>
  </section>
</template>
