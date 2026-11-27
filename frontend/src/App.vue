<template>
  <div class="chart-view">
    <ChartToolbar
        @symbol="onSymbol"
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
        <canvas ref="canvasRef"/>

        <div v-if="ohlcCandle" class="ohlc-bar">
          <span class="sym">{{ market.symbol }}</span>
          <span class="tf">{{ market.timeframe }}</span>
          <span class="time">
            {{ formatTime(ohlcCandle.time) }}
          </span>

          <span>
            O
            <b :class="candleColor">
              {{ fmt(ohlcCandle.open) }}
            </b>
          </span>

          <span>
            H
            <b :class="candleColor">
              {{ fmt(ohlcCandle.high) }}
            </b>
          </span>

          <span>
            L
            <b :class="candleColor">
              {{ fmt(ohlcCandle.low) }}
            </b>
          </span>

          <span>
            C
            <b :class="candleColor">
              {{ fmt(ohlcCandle.close) }}
            </b>
          </span>

          <span class="chg" :class="candleColor">
            {{ changeText(ohlcCandle) }}
          </span>
        </div>

        <div
            v-if="market.historyLoading"
            class="history-status"
        >
          Loading older candles…
        </div>

        <div
            v-else-if="market.historyError"
            class="history-status history-error"
        >
          History error: {{ market.historyError }}
        </div>

        <div
            v-else-if="market.historyExhausted"
            class="history-status"
        >
          Reached the oldest available candle
        </div>

        <div v-if="market.loading" class="overlay">
          Loading candles…
        </div>

        <div
            v-else-if="market.error"
            class="overlay error"
        >
          Error: {{ market.error }}
        </div>

        <div
            v-else-if="market.candles.length === 0"
            class="overlay"
        >
          No market data available.
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref, watch,} from 'vue'

import ChartToolbar from './components/ChartToolbar.vue'
import {ChartEngine, type ChartViewportState,} from './chart/engine/chart_engine'
import {MouseController} from './chart/interactions/mouse_controller'
import {useMarketStore} from './stores/market_store'
import type {Candle} from './types'

const market = useMarketStore()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const containerRef = ref<HTMLDivElement | null>(null)

const ohlcCandle = ref<Candle | null>(null)
const candleColor = ref('')

let engine: ChartEngine | null = null
let mouse: MouseController | null = null

let resizeObserver: ResizeObserver | null = null

let crosshairRaf: number | null = null

let disposed = false

const tools = [
  {id: 'crosshair', icon: '✛', title: 'Crosshair'},
  {id: 'trend', icon: '╱', title: 'Trend Line'},
  {id: 'hline', icon: '─', title: 'Horizontal Line'},
  {id: 'rect', icon: '▭', title: 'Rectangle'},
  {id: 'fib', icon: 'Φ', title: 'Fibonacci'},
  {id: 'text', icon: 'T', title: 'Text'},
  {id: 'eraser', icon: '⌫', title: 'Remove'},
]

function fmt(value: number): string {
  return value.toFixed(2)
}

function candleColorOf(
    candle: Candle | null,
): string {
  if (!candle) return ''

  return candle.close >= candle.open
      ? 'up'
      : 'down'
}

function changeText(candle: Candle): string {
  const diff = candle.close - candle.open

  const percentage =
      candle.open !== 0
          ? (diff / candle.open) * 100
          : 0

  const sign = diff >= 0 ? '+' : ''

  return (
      `${sign}${diff.toFixed(2)} ` +
      `(${sign}${percentage.toFixed(2)}%)`
  )
}

function formatTime(unixSec: number): string {
  const date = new Date(unixSec * 1000)

  const yyyy = date.getUTCFullYear()

  const mm = String(
      date.getUTCMonth() + 1,
  ).padStart(2, '0')

  const dd = String(
      date.getUTCDate(),
  ).padStart(2, '0')

  const HH = String(
      date.getUTCHours(),
  ).padStart(2, '0')

  const MM = String(
      date.getUTCMinutes(),
  ).padStart(2, '0')

  return `${yyyy}-${mm}-${dd} ${HH}:${MM}`
}


function updateOhlcHover(): void {
  if (!engine) return

  const hovered = engine.getCrosshairCandle()

  const target =
      hovered ??
      (
          market.candles.length > 0
              ? market.candles[market.candles.length - 1]
              : null
      )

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


/**
 * ChartEngine reports the visible candle range.
 *
 * When the user approaches the left history boundary,
 * request the next older REST page.
 */
function onViewportChanged(
    state: ChartViewportState,
): void {
  if (disposed) return

  if (
      state.nearHistoryStart &&
      !market.historyExhausted
  ) {
    void market.loadOlder()
  }
}


async function onTimeframe(
    timeframe: string,
): Promise<void> {
  if (market.timeframe === timeframe) return

  market.timeframe = timeframe

  engine?.setSymbol(
      market.symbol,
      market.timeframe,
  )

  engine?.scrollToLatest()

  await market.load()
}


async function onSymbol(
    symbol: string,
): Promise<void> {
  if (market.symbol === symbol) return

  market.symbol = symbol

  engine?.setSymbol(
      market.symbol,
      market.timeframe,
  )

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

  disposed = false

  engine = new ChartEngine(canvasRef.value)

  mouse = new MouseController(
      canvasRef.value,
      engine,
  )

  await market.loadSymbols()

  if (disposed || !engine) return

  engine.setSymbol(
      market.symbol,
      market.timeframe,
  )

  await market.load()

  if (disposed || !engine) return

  // Register the historical viewport event.
  engine.setViewportChangeHandler(
      onViewportChanged,
  )

  // Update the OHLC toolbar when the crosshair moves.
  const originalSetCrosshair =
      engine.setCrosshair.bind(engine)

  engine.setCrosshair = (visible, x, y) => {
    originalSetCrosshair(visible, x, y)
    scheduleOhlcUpdate()
  }

  // Load the first historical page.
  await market.load()

  if (disposed || !engine) return

  engine.setCandles(market.candles)

  // Start the existing live WebSocket.
  market.startLive()

  if (containerRef.value) {
    resizeObserver = new ResizeObserver(() => {
      engine?.resize()
    })

    resizeObserver.observe(
        containerRef.value,
    )
  }

  updateOhlcHover()
})


/**
 * Send every sorted market data update to Canvas.
 *
 * Historical pages, as well as live WebSocket messages,
 * use the same candle collection.
 */
watch(
    () => market.candles,
    (newCandles) => {
      if (!engine) return

      engine.setCandles(newCandles)

      updateOhlcHover()
    },
)


watch(
    () => market.timeframe,
    (timeframe) => {
      engine?.setSymbol(
          market.symbol,
          timeframe,
      )
    },
)


onBeforeUnmount(() => {
  disposed = true

  engine?.setViewportChangeHandler(null)

  market.stopLive()

  mouse?.dispose()

  engine?.dispose()

  resizeObserver?.disconnect()

  if (crosshairRaf !== null) {
    cancelAnimationFrame(crosshairRaf)
    crosshairRaf = null
  }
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
  flex-wrap: wrap;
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

.history-status {
  position: absolute;
  top: 42px;
  left: 12px;
  z-index: 2;
  padding: 5px 9px;
  border-radius: 4px;
  background: rgba(30, 34, 45, 0.9);
  color: #9ca3af;
  font-size: 11px;
  pointer-events: none;
}

.history-error {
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
