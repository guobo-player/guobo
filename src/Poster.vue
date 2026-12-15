<script setup>
import { computed, ref, watch } from 'vue'
import { Film, Play } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import { durationText } from './media.js'
import { playTarget } from './state.js'

const props = defineProps({ item: Object, history: Boolean })
const imageUrl = computed(() => import.meta.env.BASE_URL + 'api/cover' + props.item.poster)
const router = useRouter()
const broken = ref(false)
watch(() => props.item.poster, () => broken.value = false)
const ratio = computed(() => props.item.duration > 0 ? Math.min(100, Math.round(100 * props.item.time / props.item.duration)) : 0)
function open() {
  router.push(playTarget(props.item))
}
</script>

<template>
  <button class="poster" @click="open">
    <span class="art">
      <img v-if="item.poster && !broken" :src="imageUrl" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="broken = true" />
      <span v-else class="placeholder" aria-hidden="true"><Film :size="26" />{{ item.title }}</span>
      <span v-if="!history && item.remark" class="badge">{{ item.remark }}</span>
      <span class="hover-play"><Play fill="currentColor" :size="21" /></span>
      <span v-if="history" class="watched"><span :style="{ width: ratio + '%' }"></span></span>
    </span>
    <strong :title="item.title">{{ item.title }}</strong>
    <small v-if="history">{{ item.episodeName || '视频链接' }} · {{ item.duration > 0 ? ratio + '%' : durationText(item.time) }}</small>
    <small v-else>{{ [item.year, item.area, item.category].filter(Boolean).join(' · ') }}</small>
  </button>
</template>
