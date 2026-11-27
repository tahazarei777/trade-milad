<template>
  <div ref="chartContainer" class="tv-chart-container"></div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { createChart, ColorType, CrosshairMode } from 'lightweight-charts';
import type { IChartApi, ISeriesApi, CandlestickData, Time } from 'lightweight-charts';

// پراپ‌ها: آرایه‌ای از کندل‌ها با ساختار { time, open, high, low, close }
const props = defineProps<{
  candles: CandlestickData<Time>[];
}>();

const chartContainer = ref<HTMLElement | null>(null);
let chart: IChartApi | null = null;
let candlestickSeries: ISeriesApi<'Candlestick'> | null = null;

const initChart = () => {
  if (!chartContainer.value) return;

  // ایجاد چارت با تم تیرهٔ TradingView
  chart = createChart(chartContainer.value, {
    layout: {
      background: { type: ColorType.Solid, color: '#131722' }, // رنگ پس‌زمینهٔ TradingView
      textColor: '#d1d4dc',
    },
    grid: {
      vertLines: { color: '#1e222d' },
      horzLines: { color: '#1e222d' },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
    },
    rightPriceScale: {
      borderColor: '#2a2e39',
    },
    timeScale: {
      borderColor: '#2a2e39',
      timeVisible: true,
      secondsVisible: false,
    },
    // ابعاد اولیه – بعداً به‌صورت واکنش‌گرا تنظیم می‌شود
    width: chartContainer.value.clientWidth,
    height: chartContainer.value.clientHeight || 500,
  });

  // افزودن سری کندل‌استیک
  candlestickSeries = chart.addCandlestickSeries({
    upColor: '#26a69a',
    downColor: '#ef5350',
    borderVisible: false,
    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
  });

  // بارگذاری داده‌های اولیه
  if (props.candles.length > 0) {
    candlestickSeries.setData(props.candles);
  }

  // تنظیم واکنش‌گرایی ابعاد
  const resizeObserver = new ResizeObserver(() => {
    if (chart && chartContainer.value) {
      chart.applyOptions({
        width: chartContainer.value.clientWidth,
        height: chartContainer.value.clientHeight,
      });
    }
  });
  resizeObserver.observe(chartContainer.value);

  // پاک‌سازی هنگام unmount
  onBeforeUnmount(() => {
    resizeObserver.disconnect();
    chart?.remove();
    chart = null;
    candlestickSeries = null;
  });
};

// هر بار که آرایهٔ کندل‌ها تغییر کند، چارت را به‌روز کن
watch(
  () => props.candles,
  (newCandles) => {
    if (candlestickSeries && newCandles.length > 0) {
      candlestickSeries.setData(newCandles);
    }
  },
  { deep: true }
);

onMounted(initChart);
</script>

<style scoped>
.tv-chart-container {
  width: 100%;
  height: 100%;
  position: relative;
}
</style>