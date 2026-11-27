<template>
  <div class="chart-view">
    <div class="chart-wrapper">
      <TradingViewChart
        :key="chartKey"
        ref="chartRef"
        :candles="market.candles"
        :history-loading="market.historyLoading"
        :history-exhausted="market.historyExhausted"
        @near-history-start="loadOlderCandles"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TradingViewChart from '../components/TradingViewChart.vue'
import { useMarketStore } from '../stores/market_store'

const market = useMarketStore()

const chartRef = ref<InstanceType<typeof TradingViewChart> | null>(null)

const chartKey = computed(
  () => `${market.exchange}:${market.symbol}:${market.timeframe}`,
)

let isUnmounted = false

async function initialize(): Promise<void> {
  await Promise.all([
    market.loadSymbols(),
    market.load(),
  ])

  if (!isUnmounted) {
    market.startLive()
  }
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

// Expose these methods to App.vue, which handles TopNavbar events.
defineExpose({ resetChart, goToLatest })

watch(() => [market.symbol, market.timeframe], async () => {
  market.stopLive()
  await market.load()

  if (!isUnmounted) {
    market.startLive()
  }
})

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
