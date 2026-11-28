
<template>
  <div class="chart-view">
    <div class="chart-wrapper">
      <TradingViewChart
        ref="chartRef"
        :market-key="displayMarketKey"
        :candles="displayCandles"
        :candle-revision="market.candleRevision"
        :live-price="market.livePrice?.price ?? null"
        :history-loading="market.historyLoading"
        :history-exhausted="market.historyExhausted"
        @near-history-start="loadOlderCandles"
      />

      <!-- Market loading -->
      <Transition name="fade">
        <div
          v-if="market.loading"
          class="chart-message loading-message"
          role="status"
        >
          <span class="loader"></span>
          <span>
            در حال دریافت اطلاعات {{ market.symbol }}...
          </span>
        </div>
      </Transition>

      <!-- Market loading error -->
      <div
        v-if="market.error"
        class="chart-message error-message"
        role="alert"
      >
        <span>
          دریافت اطلاعات {{ market.symbol }} ناموفق بود.
        </span>

        <small>{{ market.error }}</small>

        <button
          type="button"
          class="retry-btn"
          @click="retryLoad"
        >
          تلاش مجدد
        </button>
      </div>

      <!-- Empty market -->
      <div
        v-if="
          !market.loading &&
          !market.error &&
          displayCandles.length === 0
        "
        class="chart-message empty-message"
      >
        اطلاعاتی برای نمایش این نماد وجود ندارد.
      </div>

      <!-- WebSocket error -->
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

      <!-- Historical loading -->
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
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'

import TradingViewChart from '../components/TradingViewChart.vue'
import { useMarketStore } from '../stores/market_store'
import type { Candle } from '../types'

const market = useMarketStore()

const chartRef = ref<
  InstanceType<typeof TradingViewChart> | null
>(null)

// Candle data currently displayed on the chart.
// This is intentionally separate from market.candles so the previous
// market stays visible while the next request is loading.
const displayCandles = shallowRef<Candle[]>([])

// Identifies the market whose candle data is currently displayed.
// It changes only after successful loading of the next market.
const displayMarketKey = ref('')

let isUnmounted = false
let loadSequence = 0
let isSwitchingMarket = false

function currentMarketKey(): string {
  return [
    market.exchange,
    market.symbol,
    market.timeframe,
  ].join(':')
}

function isRequestOutdated(
  sequence: number,
  requestedKey: string,
): boolean {
  return (
    isUnmounted ||
    sequence !== loadSequence ||
    requestedKey !== currentMarketKey()
  )
}

/**
 * Load the selected symbol/timeframe.
 *
 * Only the latest request may replace the displayed candles
 * or start a WebSocket connection.
 */
async function loadCurrentMarket(): Promise<void> {
  const sequence = ++loadSequence
  const requestedKey = currentMarketKey()

  isSwitchingMarket = true

  // Stop the previous market connection immediately.
  market.stopLive()

  try {
    await market.load()

    if (isRequestOutdated(sequence, requestedKey)) {
      return
    }

    // On API error, retain the previous chart.
    // The error banner informs the user about the failed switch.
    if (market.error) {
      return
    }

    // Commit the new market only after successful API completion.
    displayCandles.value = market.candles
    displayMarketKey.value = requestedKey

    await nextTick()

    if (isRequestOutdated(sequence, requestedKey)) {
      return
    }

    // The chart resets its logical range when marketKey changes.
    // This call ensures the newest candle is visible after the update.
    if (displayCandles.value.length > 0) {
      chartRef.value?.scrollToLatest()
    }

    // Start only the latest selected market's live connection.
    market.startLive()
  } finally {
    if (sequence === loadSequence) {
      isSwitchingMarket = false
    }
  }
}

/**
 * Keep the display synchronized with history pagination
 * and WebSocket candle-array replacements.
 *
 * During a market switch, only loadCurrentMarket is allowed
 * to commit the new symbol's candles.
 */
watch(
  () => market.candles,
  candles => {
    if (
      isSwitchingMarket ||
      market.loading ||
      market.error
    ) {
      return
    }

    displayCandles.value = candles
  },
  { flush: 'post' },
)

/**
 * One watcher handles both symbol and timeframe changes.
 */
watch(
  () => [
    market.exchange,
    market.symbol,
    market.timeframe,
  ],
  () => {
    void loadCurrentMarket()
  },
  { flush: 'post' },
)

async function initialize(): Promise<void> {
  // Symbol loading should not block initial candle loading.
  void market.loadSymbols()

  await loadCurrentMarket()
}

function loadOlderCandles(): void {
  if (
    market.loading ||
    market.historyLoading ||
    market.historyExhausted ||
    isSwitchingMarket
  ) {
    return
  }

  void market.loadOlder()
}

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
  isUnmounted = false
  void initialize()
})

onBeforeUnmount(() => {
  isUnmounted = true

  // Invalidate all pending requests.
  loadSequence += 1

  // Stop the active market connection.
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
  flex-direction: column;
  align-items: center;
  gap: 9px;

  padding: 11px 16px;
  border-radius: 6px;

  font-size: 12px;
  text-align: center;
}

.loading-message {
  flex-direction: row;

  color: #d1d4dc;
  background: rgba(30, 34, 45, .94);
  border: 1px solid #343b4b;
}

.error-message {
  color: #fff;
  background: #8e2633;
  border: 1px solid #b53c4b;

  line-height: 1.8;
}

.error-message small {
  max-width: 330px;
  color: rgba(255,255,255,.8);
  overflow-wrap: anywhere;
}

.empty-message {
  color: #d1d4dc;
  background: rgba(30, 34, 45, .94);
  border: 1px solid #343b4b;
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
