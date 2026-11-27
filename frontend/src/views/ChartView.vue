<template>
  <div class="chart-view">
    <div class="timeframe-bar">
      <button
        v-for="tf in timeframes"
        :key="tf"
        :class="{ active: tf === activeTimeframe }"
        @click="changeTimeframe(tf)"
      >
        {{ tf }}
      </button>
    </div>

    <div class="chart-wrapper">
      <TradingViewChart :candles="formattedCandles" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import TradingViewChart from '../components/TradingViewChart.vue';

const timeframes = ['1m', '5m', '15m', '1h', '4h', '1d'];
const activeTimeframe = ref('1h');

const now = Math.floor(Date.now() / 1000);
const candles = ref(
  Array.from({ length: 200 }).map((_, i) => {
    const base = 60000 + Math.sin(i / 10) * 500 + i * 2;
    const open = base;
    const close = base + (Math.random() - 0.5) * 200;
    const high = Math.max(open, close) + Math.random() * 100;
    const low = Math.min(open, close) - Math.random() * 100;
    return {
      time: (now - (200 - i) * 3600) as any,
      open,
      high,
      low,
      close,
    };
  })
);

const formattedCandles = computed(() => candles.value);

const changeTimeframe = (tf: string) => {
  activeTimeframe.value = tf;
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
  gap: 2px;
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

.timeframe-bar button.active {
  background: #2962ff;
  color: #fff;
}

.chart-wrapper {
  flex: 1;
  position: relative;
}
</style>