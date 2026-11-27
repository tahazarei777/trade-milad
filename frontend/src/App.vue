<template>
  <div class="tv-layout">
    <TopNavbar @reset="chartRef?.resetChart()" @latest="chartRef?.goToLatest()" />
    <div class="tv-main">
      <LeftToolbar />
      <div class="tv-center">
        <ChartView ref="chartRef" />
      </div>
      <RightSidebar />
    </div>
    <PluginNotificationHost />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import TopNavbar from './components/TopNavbar.vue'
import LeftToolbar from './components/LeftToolbar.vue'
import ChartView from './views/ChartView.vue'
import RightSidebar from './components/RightSidebar.vue'
import PluginNotificationHost from './components/PluginNotificationHost.vue'
import { watch } from 'vue'
import { useMarketStore } from './stores/market_store'

const market = useMarketStore()

const priceFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 8,
})

watch(
  () => [
    market.symbol,
    market.livePrice?.price,
  ],
  ([symbol, price]) => {
    if (typeof price === 'number' && Number.isFinite(price)) {
      document.title =
        `${symbol} ${priceFormatter.format(price)} | TradeMilad`
    } else {
      document.title = `${symbol} | TradeMilad`
    }
  },
  { immediate: true },
)
const chartRef = ref<InstanceType<typeof ChartView> | null>(null)
</script>

<style>
.tv-layout {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100vw;
}

.tv-main {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.tv-center {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
}
</style>
