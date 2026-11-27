<template>
  <div class="chart-view">
    <ChartToolbar
      @timeframe="onTimeframe"
      @sync="onSync"
      @reset="onReset"
      @latest="onLatest"
    />

    <div class="chart-body">
      <aside class="left-sidebar">
        <button
          v-for="tool in tools"
          :key="tool.id"
          class="tool"
          :title="tool.title"
        >
          {{ tool.icon }}
        </button>
      </aside>

      <div ref="containerRef" class="chart-container">
        <canvas ref="canvasRef" />

        <div v-if="ohlcCandle" class="ohlc-bar">
          <span class="sym">{{ market.symbol }}</span>
          <span class="tf">{{ market.timeframe }}</span>
          <span class="time">{{ formatTime(ohlcCandle.time) }}</span>
          <span>
            O
            <b :class="candleColor">{{ fmt(ohlcCandle.open) }}</b>
          </span>
          <span>
            H
            <b :class="candleColor">{{ fmt(ohlcCandle.high) }}</b>
          </span>
          <span>
            L
            <b :class="candleColor">{{ fmt(ohlcCandle.low) }}</b>
          </span>
          <span>
            C
            <b :class="candleColor">{{ fmt(ohlcCandle.close) }}</b>
          </span>
          <span class="chg" :class="candleColor">
            {{ changeText(ohlcCandle) }}
          </span>
        </div>

        <div v-if="market.loading" class="overlay">
          Loading candles…
        </div>
        <div v-else-if="market.error" class="overlay error">
          Error: {{ market.error }}
        </div>
        <div
          v-else-if="market.candles.length === 0"
          class="overlay"
        >
          No data. Click ⟳ (Sync) to fetch 1000 candles from LBank.
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'

import ChartToolbar from './components/ChartToolbar.vue'
import { ChartEngine } from './chart/engine/chart_engine'
import { MouseController } from './chart/interactions/mouse_controller'
import { useMarketStore } from './stores/market_store'
import type { Candle } from './types'

const market = useMarketStore()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const containerRef = ref<HTMLDivElement | null>(null)
const ohlcCandle = ref<Candle | null>(null)

let engine: ChartEngine | null = null
let mouse: MouseController | null = null
let resizeObserver: ResizeObserver | null = null
let crosshairRaf: number | null = null

const tools = [
  { id: 'crosshair', icon: '✛', title: 'Crosshair' },
  { id: 'trend', icon: '╱', title: 'Trend Line' },
  { id: 'hline', icon: '─', title: 'Horizontal Line' },
  { id: 'rect', icon: '▭', title: 'Rectangle' },
  { id: 'fib', icon: 'Φ', title: 'Fibonacci' },
  { id: 'text', icon: 'T', title: 'Text' },
  { id: 'eraser', icon: '⌫', title: 'Remove' },
]

function fmt(v: number): string {
  return v.toFixed(2)
}

function candleColorOf(c: Candle | null): string {
  if (!c) return ''
  return c.close >= c.open ? 'up' : 'down'
}

const candleColor = ref('')

function changeText(c: Candle): string {
  const diff = c.close - c.open
  const pct = c.open !== 0 ? (diff / c.open) * 100 : 0
  const sign = diff >= 0 ? '+' : ''
  return `${sign}${diff.toFixed(2)} (${sign}${pct.toFixed(2)}%)`
}

function formatTime(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  const yyyy = d.getUTCFullYear()
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const HH = String(d.getUTCHours()).padStart(2, '0')
  const MM = String(d.getUTCMinutes()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd} ${HH}:${MM}`
}

function updateOhlcHover(): void {
  if (!engine) return
  const hovered = engine.getCrosshairCandle()
  const target =
    hovered ??
    (market.candles.length > 0
      ? market.candles[market.candles.length - 1]
      : null)
  ohlcCandle.value = target
  candleColor.value = candleColorOf(target)
}

function scheduleOhlcUpdate(): void {
  if (crosshairRaf !== null) return
  crosshairRaf = requestAnimationFrame(() => {
    crosshairRaf = null
    updateOhlcHover()
  })
}

async function onTimeframe(tf: string): Promise<void> {
  market.timeframe = tf
  engine?.scrollToLatest()
  await market.load()
}

async function onSync(): Promise<void> {
  await market.sync()
}

function onReset(): void {
  engine?.resetView()
}

function onLatest(): void {
  engine?.scrollToLatest()
}

onMounted(async () => {
  if (!canvasRef.value) return
  engine = new ChartEngine(canvasRef.value)
  mouse = new MouseController(canvasRef.value, engine)

  // Hook crosshair updates to refresh the OHLC bar
  const original = engine.setCrosshair.bind(engine)
  engine.setCrosshair = (v, x, y) => {
    original(v, x, y)
    scheduleOhlcUpdate()
  }

  await market.load()
  engine.setCandles(market.candles)
  engine.setSymbol(market.symbol, market.timeframe)

  market.startLive(3000)

  if (containerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      engine?.resize()
    })
    resizeObserver.observe(containerRef.value)
  }

  updateOhlcHover()
})

watch(
  () => market.candles,
  (newCandles) => {
    if (!engine) return
    engine.setCandles(newCandles)
    engine.setSymbol(market.symbol, market.timeframe)
    updateOhlcHover()
  },
  { deep: true },
)

watch(
  () => market.timeframe,
  () => {
    engine?.setSymbol(market.symbol, market.timeframe)
  },
)

onBeforeUnmount(() => {
  market.stopLive()
  mouse?.dispose()
  engine?.dispose()
  resizeObserver?.disconnect()
  if (crosshairRaf !== null) cancelAnimationFrame(crosshairRaf)
})
</script>

<style scoped>
.chart-view {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  background: #131722;
  color: #d1d4dc;
  overflow: hidden;
}

.chart-body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.left-sidebar {
  width: 42px;
  background: #1e222d;
  border-right: 1px solid #2a2e39;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 8px;
  gap: 4px;
  flex-shrink: 0;
}

.tool {
  width: 34px;
  height: 34px;
  background: transparent;
  border: none;
  color: #787b86;
  font-size: 16px;
  cursor: pointer;
  border-radius: 4px;
}

.tool:hover {
  background: #2a2e39;
  color: #d1d4dc;
}

.chart-container {
  flex: 1;
  position: relative;
  min-width: 0;
  min-height: 0;
}

.chart-container canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.ohlc-bar {
  position: absolute;
  top: 8px;
  left: 12px;
  display: flex;
  gap: 10px;
  font-family: ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: 11px;
  color: #787b86;
  pointer-events: none;
  background: rgba(19, 23, 34, 0.65);
  padding: 4px 8px;
  border-radius: 3px;
  z-index: 2;
}

.ohlc-bar b {
  font-weight: 600;
}

.ohlc-bar .up {
  color: #089981;
}

.ohlc-bar .down {
  color: #f23645;
}

.ohlc-bar .sym {
  color: #d1d4dc;
  font-weight: 700;
}

.ohlc-bar .tf {
  color: #2962ff;
  font-weight: 700;
}

.ohlc-bar .time {
  color: #787b86;
}

.ohlc-bar .chg.up {
  color: #089981;
}

.ohlc-bar .chg.down {
  color: #f23645;
}

.overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(19, 23, 34, 0.75);
  color: #787b86;
  font-size: 14px;
  text-align: center;
  padding: 20px;
  z-index: 3;
  pointer-events: none;
}

.overlay.error {
  color: #f23645;
}
</style>