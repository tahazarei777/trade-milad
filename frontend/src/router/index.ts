import { createRouter, createWebHistory } from 'vue-router'

import ChartView from '../views/ChartView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'chart', component: ChartView },
  ],
})

export default router