import { defineStore } from 'pinia'
import { shallowRef } from 'vue'

export const useChartContextStore = defineStore('chartContext', () => {
  const chart = shallowRef<any>(null)
  const series = shallowRef<any>(null)
  const container = shallowRef<HTMLElement | null>(null)
  function set(c: any, s: any, el: HTMLElement | null) { chart.value = c; series.value = s; container.value = el }
  function clear() { chart.value = null; series.value = null; container.value = null }
  return { chart, series, container, set, clear }
})