<template>
  <div class="chart-view">
    <!-- نوار بالای تایم‌فریم (بعداً در گام ۴ کامل می‌شود) -->
    <div class="timeframe-bar">
      <button v-for="tf in timeframes" :key="tf" @click="changeTimeframe(tf)">
        {{ tf }}
      </button>
    </div>

    <!-- چارت جدید TradingView-style -->
    <div class="chart-wrapper">
      <TradingViewChart :candles="formattedCandles" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useMarketStore } from '@/stores/market'; // مسیر استور خود را تنظیم کنید
import TradingViewChart from '@/components/TradingViewChart.vue';

const market = useMarketStore();

// فرض بر این است که market.candles آرایه‌ای از کندل‌ها با ساختار فعلی شماست
const formattedCandles = computed(() => {
  return market.candles.map((c: any) => ({
    time: c.time, // یا c.timestamp، بسته به ساختار داده شما
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
});

const timeframes = ['1m', '5m', '15m', '1h', '4h', '1d'];
const changeTimeframe = (tf: string) => {
  market.setTimeframe(tf); // متد موجود در استور شما
};
</script>

<style scoped>
.chart-view {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #131722;
}
.timeframe-bar {
  display: flex;
  gap: 4px;
  padding: 8px 12px;
  background: #1e222d;
  border-bottom: 1px solid #2a2e39;
}
.timeframe-bar button {
  background: transparent;
  border: none;
  color: #d1d4dc;
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}
.timeframe-bar button:hover {
  background: #2a2e39;
}
.chart-wrapper {
  flex: 1;
  position: relative;
}
</style>