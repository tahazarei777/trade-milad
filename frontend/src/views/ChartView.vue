<template>
  <div class="chart-view">
    <ChartToolbar
      @symbol="onSymbolChange"
      @timeframe="onTimeframeChange"
      @sync="syncMarket"
      @reset="resetChart"
      @latest="goToLatest"
    />

    <div class="chart-wrapper">
      <TradingViewChart
        :key="chartKey"
        ref="chartRef"
        :candles="market.candles"
        :history-loading="market.historyLoading"
        :history-exhausted="market.historyExhausted"
        @near-history-start="loadOlderCandles"
      />

      <div
        v-if="market.loading && market.candles.length === 0"
        class="chart-message loading-message"
      >
        در حال دریافت اطلاعات بازار...
      </div>

      <div
        v-if="market.error"
        class="chart-message error-message"
        role="alert"
      >
        {{ market.error }}
      </div>

      <div
        v-if="market.connectionError"
        class="connection-message"
      >
        خطای اتصال: {{ market.connectionError }}
      </div>

      <div
        v-if="market.historyLoading"
        class="history-message"
      >
        در حال دریافت کندل‌های قدیمی‌تر...
      </div>

      <div
        v-if="market.historyError"
        class="history-error"
      >
        دریافت تاریخچه ناموفق بود: {{ market.historyError }}
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
} from 'vue'

import ChartToolbar from '../components/ChartToolbar.vue'
import TradingViewChart from '../components/TradingViewChart.vue'
import { useMarketStore } from '../stores/market_store'

const market = useMarketStore()

const chartRef = ref<
  InstanceType<typeof TradingViewChart> | null
>(null)

const chartKey = computed(
  () =>
    `${market.exchange}:${market.symbol}:${market.timeframe}`,
)

let isUnmounted = false

async function loadCurrentMarket(): Promise<void> {
  await market.load()

  if (!isUnmounted) {
    market.startLive()
  }
}

async function initialize(): Promise<void> {
  await Promise.all([
    market.loadSymbols(),
    market.load(),
  ])

  if (!isUnmounted) {
    market.startLive()
  }
}

async function onSymbolChange(symbol: string): Promise<void> {
  if (!symbol || symbol === market.symbol) {
    return
  }

  market.symbol = symbol

  await loadCurrentMarket()
}

async function onTimeframeChange(
  timeframe: string,
): Promise<void> {
  if (!timeframe || timeframe === market.timeframe) {
    return
  }

  market.timeframe = timeframe

  await loadCurrentMarket()
}

function syncMarket(): void {
  void market.sync()
}

function loadOlderCandles(): void {
  if (market.historyLoading || market.historyExhausted) {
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

onMounted(() => {
  void initialize()
})

onBeforeUnmount(() => {
  isUnmounted = true
  market.stopLive()
})
</script>

<style scoped>
.chart-view {
  display: flex;
  flex-direction: column;

  width: 100%;
  height: 100vh;
  min-height: 0;

  overflow: hidden;
  background: #131722;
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
  z-index: 10;

  transform: translateX(-50%);

  max-width: calc(100% - 30px);
  padding: 10px 16px;

  border-radius: 5px;
  font-size: 13px;
  text-align: center;
}

.loading-message {
  color: #d1d4dc;
  background: #1e222d;
  border: 1px solid #2a2e39;
}

.error-message {
  color: #fff;
  background: #b42332;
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
</style>