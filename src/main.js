import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Home from './Home.vue'
import History from './History.vue'
import './style.css'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', component: Home, meta: { title: '视频播放器' } },
    { path: '/search', component: Home, props: { search: true }, meta: { title: '搜索结果' } },
    { path: '/mini', component: () => import('./Play.vue'), meta: { title: '果播快搜' } },
    { path: '/history', component: History, meta: { title: '观看历史' } },
    { path: '/play', component: () => import('./Play.vue'), meta: { title: '播放' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(to, from, saved) {
    if (['/play','/mini'].includes(to.path) && from.path === to.path) return false
    return saved || { top: 0 }
  },
})
router.afterEach(to => { document.title = '果播 · ' + to.meta.title })
createApp(App).use(router).mount('#app')
