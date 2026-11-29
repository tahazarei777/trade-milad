<template>
  <canvas
    ref="canvas"
    class="liquidation-heatmap"
    aria-label="Liquidation heatmap overlay"
  />
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useChartContextStore } from '../stores/chart_context_store'

interface HeatmapData {
  times: string[]
  prices: number[]
  longCells?: number[][]
  shortCells?: number[][]
  cells?: number[][]
  bucketSize: number
  maxUsd: number
  hasSnapshot?: boolean[]
}

const props = defineProps<{ coin: string; timeframe: string }>()
const chartCtx = useChartContextStore()
const canvas = ref<HTMLCanvasElement | null>(null)

let heatmap: HeatmapData | null = null
let resizeObserver: ResizeObserver | null = null
let activeChart: any = null
let requestSequence = 0

function providerTimeframe(value: string): string {
  return value === '1h' || value === '4h' || value === '1d' || value === '1w' || value === '1M'
    ? '1h'
    : '15m'
}

async function loadHeatmap(): Promise<void> {
  const sequence = ++requestSequence
  heatmap = null
  draw()
  if (!props.coin) return

  try {
    const tf = providerTimeframe(props.timeframe)
    const response = await fetch(
      `/api/liquidations/heatmap/${encodeURIComponent(props.coin)}?tf=${tf}&hours=24&clusters=8`,
      { headers: { Accept: 'application/json' } },
    )
    const payload = await response.json()
    if (!response.ok) {
      throw new Error(payload.detail || 'Liquidation data unavailable')
    }
    if (sequence !== requestSequence) return
    heatmap = payload.data as HeatmapData
    draw()
  } catch (error) {
    console.warn('[liquidations] Heatmap could not be loaded:', error)
  }
}

function draw(): void {
  const element = canvas.value
  const chart = chartCtx.chart
  const series = chartCtx.series
  if (!element || !chart || !series) return

  const bounds = element.getBoundingClientRect()
  const dpr = window.devicePixelRatio || 1
  const width = Math.max(1, Math.floor(bounds.width * dpr))
  const height = Math.max(1, Math.floor(bounds.height * dpr))
  if (element.width !== width || element.height !== height) {
    element.width = width
    element.height = height
  }

  const context = element.getContext('2d')
  if (!context) return
  context.setTransform(dpr, 0, 0, dpr, 0, 0)
  context.clearRect(0, 0, bounds.width, bounds.height)

  if (!heatmap?.times?.length || !heatmap.prices?.length) return

  const timeScale = chart.timeScale()
  const priceToCoordinate = (price: number) => series.priceToCoordinate(price)
  const timeCoordinates = heatmap.times.map(value =>
    timeScale.timeToCoordinate(Math.floor(new Date(value).getTime() / 1000)),
  )
  const maxUsd = Math.max(1, heatmap.maxUsd || 1)
  const bucketSize = heatmap.bucketSize || 0

  for (let timeIndex = 0; timeIndex < heatmap.times.length; timeIndex++) {
    const x = timeCoordinates[timeIndex]
    if (x === null || x === undefined) continue
    if (heatmap.hasSnapshot && !heatmap.hasSnapshot[timeIndex]) continue

    const previous = timeIndex > 0 ? timeCoordinates[timeIndex - 1] : null
    const next = timeIndex + 1 < timeCoordinates.length ? timeCoordinates[timeIndex + 1] : null
    const step = next !== null && next !== undefined
      ? Math.abs(next - x)
      : previous !== null && previous !== undefined
        ? Math.abs(x - previous)
        : 8
    const left = timeIndex === 0 ? x - step / 2 : (previous !== null && previous !== undefined ? (previous + x) / 2 : x - step / 2)
    const right = timeIndex === timeCoordinates.length - 1
      ? x + step / 2
      : (x + (next ?? x + step)) / 2

    for (let priceIndex = 0; priceIndex < heatmap.prices.length; priceIndex++) {
      const lower = heatmap.prices[priceIndex]
      const upper = lower + bucketSize
      const y1 = priceToCoordinate(upper)
      const y2 = priceToCoordinate(lower)
      if (y1 === null || y2 === null) continue

      const longUsd = heatmap.longCells?.[timeIndex]?.[priceIndex] ?? 0
      const shortUsd = heatmap.shortCells?.[timeIndex]?.[priceIndex] ?? 0
      const total = heatmap.cells?.[timeIndex]?.[priceIndex] ?? longUsd + shortUsd
      if (total <= 0) continue

      const intensity = Math.min(0.82, 0.08 + Math.log1p(total) / Math.log1p(maxUsd) * 0.68)
      const mid = left + (right - left) / 2
      context.fillStyle = `rgba(28, 183, 145, ${intensity})`
      context.fillRect(left, Math.min(y1, y2), mid - left, Math.max(1, Math.abs(y2 - y1)))
      context.fillStyle = `rgba(232, 83, 104, ${intensity})`
      context.fillRect(mid, Math.min(y1, y2), right - mid, Math.max(1, Math.abs(y2 - y1)))
    }
  }
}

function attachChart(): void {
  const chart = chartCtx.chart
  if (!chart || chart === activeChart) return
  if (activeChart) {
    activeChart.timeScale().unsubscribeVisibleTimeRangeChange(draw)
  }
  activeChart = chart
  activeChart.timeScale().subscribeVisibleTimeRangeChange(draw)
  draw()
}

watch(() => [props.coin, props.timeframe], () => void loadHeatmap())
watch(() => chartCtx.chart, () => {
  attachChart()
  draw()
})
watch(() => chartCtx.series, draw)

onMounted(() => {
  resizeObserver = new ResizeObserver(draw)
  if (canvas.value?.parentElement) resizeObserver.observe(canvas.value.parentElement)
  attachChart()
  void loadHeatmap()
})

onBeforeUnmount(() => {
  requestSequence++
  resizeObserver?.disconnect()
  if (activeChart) activeChart.timeScale().unsubscribeVisibleTimeRangeChange(draw)
  activeChart = null
})
</script>

<style scoped>
.liquidation-heatmap {
  position: absolute;
  inset: 0;
  z-index: 3;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
