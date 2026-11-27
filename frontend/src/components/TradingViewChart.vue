<template>
  <div ref="chartEl" class="tv-chart-container"></div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { createChart, ColorType, CrosshairMode, CandlestickSeries } from 'lightweight-charts';
import type { IChartApi, ISeriesApi, CandlestickData, Time } from 'lightweight-charts';

const props = defineProps<{ candles: CandlestickData<Time>[] }>();
const chartEl = ref<HTMLElement | null>(null);
let chart: IChartApi | null = null;
let series: ISeriesApi<'Candlestick'> | null = null;
let resizeObserver: ResizeObserver | null = null;

const init = () => {
  if (!chartEl.value) return;

  chart = createChart(chartEl.value, {
    layout: {
      background: { type: ColorType.Solid, color: '#131722' },
      textColor: '#d1d4dc',
    },
    grid: {
      vertLines: { color: '#1e222d' },
      horzLines: { color: '#1e222d' },
    },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#2a2e39' },
    timeScale: {
      borderColor: '#2a2e39',
      timeVisible: true,
      secondsVisible: false,
    },
    width: chartEl.value.clientWidth,
    height: chartEl.value.clientHeight || 500,
  });

  // ✅ API جدید v5
  series = chart.addSeries(CandlestickSeries, {
    upColor: '#26a69a',
    downColor: '#ef5350',
    borderVisible: false,
    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
  });

  if (props.candles.length) series.setData(props.candles);

  resizeObserver = new ResizeObserver(() => {
    if (chart && chartEl.value) {
      chart.applyOptions({
        width: chartEl.value.clientWidth,
        height: chartEl.value.clientHeight,
      });
    }
  });
  resizeObserver.observe(chartEl.value);
};

watch(
  () => props.candles,
  (val) => {
    if (series && val.length) series.setData(val);
  },
  { deep: true }
);

onMounted(init);

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  chart?.remove();
  chart = null;
  series = null;
});
</script>

<style scoped>
.tv-chart-container {
  width: 100%;
  height: 100%;
  position: relative;
}
</style>