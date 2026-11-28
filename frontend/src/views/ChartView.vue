<template>
  <div class="chart-view">
    <div class="chart-wrapper">

      <TradingViewChart
          ref="chartRef"
          :candles="displayCandles"
          :candle-revision="market.candleRevision"
          :live-price="market.livePrice?.price ?? null"
          :history-loading="market.historyLoading"
          :history-exhausted="market.historyExhausted"
          @near-history-start="loadOlderCandles"
      />

      <!-- Loading overlay -->
      <Transition name="fade">
        <div
            v-if="market.loading"
            class="chart-message loading-message"
            role="status"
        >
          <span class="loader"></span>

          <span>
            در حال بارگذاری {{ market.symbol }}...
          </span>
        </div>
      </Transition>

      <!-- Initial / replacement load error -->
      <div
          v-if="market.error && displayCandles.length === 0"
          class="chart-message error-message"
          role="alert"
      >
        <span>{{ market.error }}</span>

        <button
            type="button"
            class="retry-btn"
            @click="retryLoad"
        >
          تلاش مجدد
        </button>
      </div>

      <!-- Live connection status -->
      <div
          v-if="
          market.connectionError &&
          !market.loading &&
          !market.error
        "
          class="connection-message"
      >
        {{ market.connectionError }}
      </div>

      <!-- Older candles loading -->
      <div
          v-if="market.historyLoading"
          class="history-message"
      >
        در حال بارگذاری تاریخچه...
      </div>

      <div
          v-if="market.historyError"
          class="history-error"
      >
        {{ market.historyError }}
      </div>

    </div>
  </div>
</template>

<script setup lang="ts">
import {nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch,} from 'vue'

import TradingViewChart from '../components/TradingViewChart.vue'

import {useMarketStore} from '../stores/market_store'
import type {Candle} from '../types'

const market = useMarketStore()

const chartRef = ref<
    InstanceType<typeof TradingViewChart> | null
>(null)

// This keeps the previous chart data visible while a new
// symbol/timeframe is being requested.
const displayCandles = shallowRef<Candle[]>([])

let isUnmounted = false
let loadSequence = 0

function currentMarketKey(): string {
  return [
    market.exchange,
    market.symbol,
    market.timeframe,
  ].join(':')
}

async function loadCurrentMarket(): Promise<void> {
  const sequence = ++loadSequence
  const requestedKey = currentMarketKey()

  // Stop the previous symbol's live connection.
  market.stopLive()

  await market.load()

  // Ignore obsolete requests and symbol changes that happened
  // while the current request was waiting for the API.
  if (
      isUnmounted ||
      sequence !== loadSequence ||
      requestedKey !== currentMarketKey()
  ) {
    return
  }

  // Replace the displayed candles only after the new request
  // has completed.
  displayCandles.value = market.candles

  await nextTick()

  // Verify that the selected market has not changed again.
  if (
      isUnmounted ||
      sequence !== loadSequence ||
      requestedKey !== currentMarketKey()
  ) {
    return
  }

  // The chart component remains mounted. Move the existing
  // chart viewport to the newest candle after replacing data.
  if (displayCandles.value.length > 0) {
    chartRef.value?.scrollToLatest()
  }

  // Start exactly one WebSocket connection for the latest market.
  market.startLive()
}

async function initialize(): Promise<void> {
  // Load symbols independently; do not delay candle loading.
  void market.loadSymbols()

  await loadCurrentMarket()
}

function loadOlderCandles(): void {
  if (
      market.loading ||
      market.historyLoading ||
      market.historyExhausted
  ) {
    return
  }

  void market.loadOlder()
}

// loadOlder(), sync() and refreshHistory() can replace the
// candle array. Keep the chart's displayed array synchronized,
// but never copy the temporary empty array during a market load.
watch(
    () => market.candles,
    candles => {
      if (!market.loading && candles.length > 0) {
        displayCandles.value = candles
      }
    },
    {flush: 'post'},
)

watch(
    () => [
      market.exchange,
      market.symbol,
      market.timeframe,
    ],
    () => {
      void loadCurrentMarket()
    },
    {flush: 'post'},
)

function resetChart(): void {
  chartRef.value?.resetView()
}

function goToLatest(): void {
  chartRef.value?.scrollToLatest()
}

function retryLoad(): void {
  void loadCurrentMarket()
}

defineExpose({
  resetChart,
  goToLatest,
})

onMounted(() => {
  void initialize()
})

onBeforeUnmount(() => {
  isUnmounted = true

  // Invalidate any pending load operation.
  loadSequence += 1

  market.stopLive()
})
</script>

<style scoped>
.chart-view {
  display: flex;
  flex-direction: column;

  width: 100%;
  flex: 1;

  min-height: 0;
  overflow: hidden;

  background: var(--tv-bg-primary);
}

.chart-wrapper {
  position: relative;

  flex: 1;
  min-height: 0;
  width: 100%;

  overflow: hidden;
}

.chart-message {
  position: absolute;
  top: 15px;
  left: 50%;

  z-index: 20;
  transform: translateX(-50%);

  max-width: calc(100% - 30px);

  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;

  padding: 10px 16px;
  border-radius: 6px;

  font-size: 12px;
  text-align: center;
}

.loading-message {
  color: #d1d4dc;
  background: rgba(30, 34, 45, .94);
  border: 1px solid #343b4b;
}

.error-message {
  flex-direction: column;

  color: #fff;
  background: #8e2633;
  border: 1px solid #b53c4b;
  line-height: 1.8;
}

.loader {
  width: 14px;
  height: 14px;

  border: 2px solid rgba(255, 255, 255, .25);
  border-top-color: var(--tv-accent);
  border-radius: 50%;

  animation: spin .7s linear infinite;
}

.retry-btn {
  padding: 5px 12px;

  border: 1px solid rgba(255, 255, 255, .45);
  border-radius: 4px;

  background: transparent;
  color: #fff;

  font-size: 11px;
  cursor: pointer;
}

.retry-btn:hover {
  background: rgba(255, 255, 255, .12);
}

.connection-message {
  position: absolute;
  top: 15px;
  right: 15px;

  z-index: 10;

  max-width: 350px;
  padding: 8px 12px;

  color: #ffb4b4;
  background: #3b1d25;
  border: 1px solid #71313d;
  border-radius: 4px;

  font-size: 12px;
}

.history-message,
.history-error {
  position: absolute;
  bottom: 15px;
  left: 50%;

  z-index: 10;
  transform: translateX(-50%);

  padding: 7px 12px;
  border-radius: 4px;

  font-size: 12px;
  white-space: nowrap;
}

.history-message {
  color: #d1d4dc;
  background: #1e222d;
  border: 1px solid #2a2e39;
}

.history-error {
  color: #ffb4b4;
  background: #3b1d25;
  border: 1px solid #71313d;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity .15s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
