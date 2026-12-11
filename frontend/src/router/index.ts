import { createRouter, createWebHistory } from 'vue-router'

import ChartView from '../views/ChartView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'chart', component: ChartView },
    { path: '/github-sync', name: 'github-sync', component: () => import('../views/GitHubSyncView.vue') },
  ],
})

export default router
