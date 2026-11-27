<template>
  <div
      ref="chartEl"
      class="tv-chart-container"
  ></div>
</template>

<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref, watch,} from 'vue'

import type {CandlestickData, IChartApi, ISeriesApi, UTCTimestamp,} from 'lightweight-charts'
import {CandlestickSeries, ColorType, createChart, CrosshairMode,} from 'lightweight-charts'

import type {Candle} from '../types'

interface Props {
  candles: Candle[]
  historyLoading: boolean
  historyExhausted: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  (event: 'near-history-start'): void
}>()

const chartEl = ref<HTMLElement | null>(null)

const INITIAL_VISIBLE_CANDLES = 180
const HISTORY_LOAD_THRESHOLD = 20

type ChartCandle = CandlestickData<UTCTimestamp>

let chart: IChartApi | null = null

let series: ISeriesApi<'Candlestick'> | null = null

let resizeObserver: ResizeObserver | null = null

let renderedCandles: Candle[] = []

function toChartCandle(candle: Candle): ChartCandle {
  // Lightweight Charts timestamp must be in seconds.
  // Convert milliseconds to seconds when necessary.
  const timestamp =
      candle.time > 10_000_000_000
          ? Math.floor(candle.time / 1000)
          : Math.floor(candle.time)

  return {
    time: timestamp as UTCTimestamp,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  }
}

function toChartData(candles: Candle[]): ChartCandle[] {
  return candles.map(toChartCandle)
}

function copyCandles(candles: Candle[]): Candle[] {
  return candles.map(candle => ({...candle}))
}

function isSameCandle(
    first: Candle,
    second: Candle,
): boolean {
  return (
      first.time === second.time &&
      first.open === second.open &&
      first.high === second.high &&
      first.low === second.low &&
      first.close === second.close
  )
}

function setInitialVisibleRange(dataLength: number): void {
  if (!chart || dataLength === 0) {
    return
  }

  const from = Math.max(
      0,
      dataLength - INITIAL_VISIBLE_CANDLES,
  )

  const to = dataLength + 5

  chart.timeScale().setVisibleLogicalRange({
    from,
    to,
  })
}

function renderCandles(nextCandles: Candle[]): void {
  if (!chart || !series) {
    return
  }

  const previousCandles = renderedCandles

  // Clear the chart when switching to a new symbol or timeframe.
  if (nextCandles.length === 0) {
    series.setData([])
    renderedCandles = []
    return
  }

  // Initial data.
  if (previousCandles.length === 0) {
    series.setData(toChartData(nextCandles))

    // Enable manual vertical price-scale control.
    series.priceScale().applyOptions({
      autoScale: false,
      scaleMargins: {
        top: 0.1,
        bottom: 0.1,
      },
    })

    setInitialVisibleRange(nextCandles.length)

    renderedCandles = copyCandles(nextCandles)
    return
  }

  // Same number of candles: usually the current live candle changed.
  if (nextCandles.length === previousCandles.length) {
    const lastIndex = nextCandles.length - 1

    const everythingBeforeLastIsSame =
        previousCandles
            .slice(0, lastIndex)
            .every((candle, index) =>
                isSameCandle(candle, nextCandles[index]),
            )

    if (everythingBeforeLastIsSame) {
      const previousLast = previousCandles[lastIndex]
      const nextLast = nextCandles[lastIndex]

      if (!isSameCandle(previousLast, nextLast)) {
        series.update(toChartCandle(nextLast))
      }

      renderedCandles = copyCandles(nextCandles)
      return
    }
  }

  // New live candles appended to the end of the dataset.
  const isAppendOnly =
      nextCandles.length > previousCandles.length &&
      previousCandles.every(
          (candle, index) =>
              isSameCandle(candle, nextCandles[index]),
      )

  if (isAppendOnly) {
    const newCandles = nextCandles.slice(
        previousCandles.length,
    )

    for (const candle of newCandles) {
      series.update(toChartCandle(candle))
    }

    renderedCandles = copyCandles(nextCandles)
    return
  }

  // Detect historical candles prepended to the beginning.
  const previousFirstIndex = nextCandles.findIndex(
      candle => candle.time === previousCandles[0].time,
  )

  const isHistoryPrepended =
      previousFirstIndex > 0 &&
      previousCandles.every(
          (candle, index) =>
              nextCandles[previousFirstIndex + index]?.time ===
              candle.time,
      )

  // setData replaces the dataset, so save the visible range first.
  const visibleRange =
      chart.timeScale().getVisibleLogicalRange()

  series.setData(toChartData(nextCandles))

  if (visibleRange && isHistoryPrepended) {
    // Shift the old visible range to keep the same candles on screen.
    chart.timeScale().setVisibleLogicalRange({
      from: visibleRange.from + previousFirstIndex,
      to: visibleRange.to + previousFirstIndex,
    })
  } else if (visibleRange) {
    chart.timeScale().setVisibleLogicalRange(visibleRange)
  } else {
    setInitialVisibleRange(nextCandles.length)
  }

  renderedCandles = copyCandles(nextCandles)
}

function onVisibleRangeChanged(
    range: { from: number; to: number } | null,
): void {
  if (!range) return
  if (props.historyLoading) return
  if (props.historyExhausted) return
  if (props.candles.length === 0) return

  // When the user gets close to the oldest candle,
  // ask the Store to load another historical page.
  if (range.from <= HISTORY_LOAD_THRESHOLD) {
    emit('near-history-start')
  }
}

function resizeChart(): void {
  if (!chart || !chartEl.value) {
    return
  }

  chart.applyOptions({
    width: Math.max(1, chartEl.value.clientWidth),
    height: Math.max(1, chartEl.value.clientHeight),
  })
}

function initializeChart(): void {
  if (!chartEl.value) {
    return
  }

  chart = createChart(chartEl.value, {
    width: Math.max(1, chartEl.value.clientWidth),
    height: chartEl.value.clientHeight || 500,

    layout: {
      background: {
        type: ColorType.Solid,
        color: '#131722',
      },
      textColor: '#d1d4dc',
    },

    grid: {
      vertLines: {
        color: '#1e222d',
      },
      horzLines: {
        color: '#1e222d',
      },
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
      rightOffset: 5,
      barSpacing: 7,
    },

    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true,
      horzTouchDrag: true,
      vertTouchDrag: false,
    },
    handleScale: {
      mouseWheel: true,
      pinch: true,

      axisPressedMouseMove: {
        time: true,
        price: true,
      },

      axisDoubleClickReset: {
        time: true,
        price: true,
      },
    },
  })

  series = chart.addSeries(CandlestickSeries, {
    upColor: '#26a69a',
    downColor: '#ef5350',

    borderVisible: false,

    wickUpColor: '#26a69a',
    wickDownColor: '#ef5350',
  })

  chart.timeScale().subscribeVisibleLogicalRangeChange(
      onVisibleRangeChanged,
  )

  resizeObserver = new ResizeObserver(() => {
    resizeChart()
  })

  resizeObserver.observe(chartEl.value)

  renderCandles(props.candles)
}

function resetView(): void {
  if (!chart || props.candles.length === 0) {
    return
  }

  chart.timeScale().fitContent()
}

function scrollToLatest(): void {
  chart?.timeScale().scrollToRealTime()
}

defineExpose({
  resetView,
  scrollToLatest,
})

watch(
    () => props.candles,
    (candles) => {
      renderCandles(candles)
    },
    {
      flush: 'post',
    },
)

onMounted(() => {
  initializeChart()
})

onBeforeUnmount(() => {
  if (chart) {
    chart.timeScale().unsubscribeVisibleLogicalRangeChange(
        onVisibleRangeChanged,
    )
  }

  resizeObserver?.disconnect()
  chart?.remove()

  resizeObserver = null
  chart = null
  series = null
  renderedCandles = []
})
</script>

<style scoped>
.tv-chart-container {
  position: relative;

  width: 100%;
  height: 100%;
  min-height: 0;

  overflow: hidden;
}
</style>