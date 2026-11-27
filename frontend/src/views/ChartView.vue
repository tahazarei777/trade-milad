<template>
  <div class="chart-view">
    <header class="toolbar">
      <span class="brand">TRADE</span>
      <span class="market">{{ market.symbol }} · {{ market.timeframe }}</span>

      <select
        v-model="market.timeframe"
        :disabled="market.loading || market.syncing"
        @change="reload"
      >
        <option value="1m">1m</option>
        <option value="5m">5m</option>
        <option value="15m">15m</option>
        <option value="1h">1h</option>
        <option value="4h">4h</option>
        <option value="1d">1d</option>
      </select>

      <button
        type="button"
        :disabled="market.syncing || market.loading"
        @click="syncData"
      >
        {{ market.syncing ? 'Syncing…' : 'Sync 1000' }}
      </button>

      <button
        type="button"
        :disabled="market.loading || market.syncing"
        @click="reload"
      >
        Reload
      </button>

      <span class="status" :class="{ error: !!market.error }">
        {{ statusText }}
      </span>
    </header>

    <div class="ohlc" v-if="hovered">
      O: {{ hovered.open.toFixed(2) }}
      · H: {{ hovered.high.toFixed(2) }}
      · L: {{ hovered.low.toFixed(2) }}
      · C: {{ hovered.close.toFixed(2) }}
      · V: {{ hovered.volume.toFixed(4) }}
    </div>
    <div class="ohlc" v-else>&nbsp;</div>

    <div class="chart-container" ref="containerRef">
      <canvas
        ref="canvasRef"
        @mousemove="onMouseMove"
        @mouseleave="onMouseLeave"
      />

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
        No data. Click “Sync 1000” to fetch from LBank.
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import { useMarketStore } from '../stores/market_store'
import { renderCandles } from '../chart/engine/simple_renderer'
import type { Candle } from '../types'

const market = useMarketStore()

const canvasRef = ref<HTMLCanvasElement | null>(null)
const containerRef = ref<HTMLDivElement | null>(null)
const crosshairX = ref<number | null>(null)
const hovered = ref<Candle | null>(null)

let resizeObserver: ResizeObserver | null = null

const statusText = computed<string>(() => {
  if (market.error) return 'Error'
  if (market.syncing) return 'Syncing…'
  if (market.loading) return 'Loading…'
  return `${market.candles.length} candles`
})

function redraw(): void {
  if (!canvasRef.value) return
  const result = renderCandles(canvasRef.value, market.candles, {
    crosshairX: crosshairX.value,
  })
  hovered.value = result.hoveredCandle
}

function onMouseMove(event: MouseEvent): void {
  if (!canvasRef.value) return
  const rect = canvasRef.value.getBoundingClientRect()
  crosshairX.value = event.clientX - rect.left
  redraw()
}

function onMouseLeave(): void {
  crosshairX.value = null
  hovered.value = null
  redraw()
}

async function reload(): Promise<void> {
  await market.load()
  redraw()
}

async function syncData(): Promise<void> {
  await market.sync()
  redraw()
}

onMounted(async () => {
  await market.load()
  redraw()

  if (containerRef.value) {
    resizeObserver = new ResizeObserver(() => redraw())
    resizeObserver.observe(containerRef.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<style scoped>
.chart-view {
  width: 100%;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: #0a192f;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  background: #112240;
  border-bottom: 1px solid #233554;
}

.brand {
  color: #64ffda;
  font-weight: 700;
  letter-spacing: 2px;
}

.market {
  color: #ccd6f6;
  font-weight: 600;
}

.toolbar select,
.toolbar button {
  background: #1d3557;
  color: #ccd6f6;
  border: 1px solid #233554;
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}

.toolbar button:disabled,
.toolbar select:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.status {
  margin-left: auto;
  font-size: 12px;
  color: #8892b0;
}

.status.error {
  color: #ef5350;
}

.ohlc {
  padding: 6px 16px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
  color: #8892b0;
  background: #0a192f;
  min-height: 22px;
}

.chart-container {
  flex: 1;
  position: relative;
  overflow: hidden;
}

.chart-container canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #8892b0;
  background: rgba(10, 25, 47, 0.6);
  font-size: 14px;
  text-align: center;
  padding: 20px;
}

.overlay.error {
  color: #ef5350;
}
</style>