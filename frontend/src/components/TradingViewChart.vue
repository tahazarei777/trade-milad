
<template>
  <div ref="chartEl" class="tv-chart-container">
    <button
      class="free-pan-toggle"
      :class="{ on: freePan }"
      type="button"
      @click="toggleFreePan"
      :title="
        freePan
          ? 'حالت آزاد روشن (درگ = X و Y)'
          : 'حالت خودکار'
      "
    >
      {{ freePan ? '🔓 free' : '🔒 auto' }}
    </button>
  </div>
</template>

<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'

import { useChartContextStore } from '../stores/chart_context_store'

import type {
  CandlestickData,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  UTCTimestamp,
} from 'lightweight-charts'

import {
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  LineStyle,
} from 'lightweight-charts'

import type { Candle } from '../types'

import {
  attachPriceScaleControl,
} from '../chart/interactions/priceScaleControl.ts'

interface Props {
  marketKey: string
  candles: Candle[]
  candleRevision: number
  livePrice: number | null
  historyLoading: boolean
  historyExhausted: boolean
}

const props = defineProps<Props>()

const chartCtx = useChartContextStore()

const emit = defineEmits<{
  (event: 'near-history-start'): void
}>()

const chartEl = ref<HTMLElement | null>(null)

const INITIAL_VISIBLE_CANDLES = 180
const HISTORY_LOAD_THRESHOLD = 20

const freePan = ref(false)

let detachPriceControl: (() => void) | null = null

type ChartCandle = CandlestickData<UTCTimestamp>

let chart: IChartApi | null = null

let series: ISeriesApi<'Candlestick'> | null = null

let resizeObserver: ResizeObserver | null = null

let livePriceLine: IPriceLine | null = null

let renderedSource: Candle[] | null = null

let renderedLength = 0

let renderedFirstTime: number | null = null

let renderedLast: Candle | null = null

// Tracks which market is currently represented by the chart.
let renderedMarketKey: string | null = null

// When true, the first successful dataset must start at the latest candles.
let needsInitialRange = true

const UP_COLOR = '#26a69a'
const DOWN_COLOR = '#ef5350'
const CLOSE_COLOR = '#787B86'

function toChartCandle(candle: Candle): ChartCandle {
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

/**
 * Update the live price line.
 *
 * When no exchange tick exists yet, the latest candle close
 * is displayed instead.
 */
function updateLivePriceLine(): void {
  if (!series) return

  const isLivePrice = (
    typeof props.livePrice === 'number' &&
    Number.isFinite(props.livePrice) &&
    props.livePrice > 0
  )

  const lastCandle =
    props.candles[props.candles.length - 1] ?? null

  const fallbackClose =
    lastCandle?.close ?? null

  const price = isLivePrice
    ? props.livePrice
    : fallbackClose

  if (
    typeof price !== 'number' ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    if (livePriceLine) {
      series.removePriceLine(livePriceLine)
      livePriceLine = null
    }

    return
  }

  const isBullish = lastCandle
    ? lastCandle.close >= lastCandle.open
    : true

  const candleColor = isBullish
    ? UP_COLOR
    : DOWN_COLOR

  const labelColor = isLivePrice
    ? candleColor
    : CLOSE_COLOR

  const options = {
    price,
    color: labelColor,
    lineWidth: 1 as const,
    lineStyle: LineStyle.Dotted,
    lineVisible: true,
    axisLabelVisible: true,
    axisLabelColor: labelColor,
    axisLabelTextColor: '#FFFFFF',
    title: isLivePrice ? 'LIVE' : 'CLOSE',
  }

  if (!livePriceLine) {
    livePriceLine = series.createPriceLine(options)
  } else {
    livePriceLine.applyOptions(options)
  }
}

/**
 * Position the visible range on the newest available candles.
 */
function setInitialVisibleRange(dataLength: number): void {
  if (!chart || dataLength === 0) return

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

/**
 * Render the selected market's candles.
 *
 * Important behavior:
 * - A different market always receives a fresh initial viewport.
 * - History pagination preserves the existing visible range.
 * - Live updates modify the existing last candle.
 */
function renderCandles(nextCandles: Candle[]): void {
  if (!chart || !series) return

  const marketChanged =
    renderedMarketKey !== props.marketKey

  if (marketChanged) {
    renderedMarketKey = props.marketKey

    // A new market must never inherit the old market's logical viewport.
    needsInitialRange = true
  }

  // Empty data can occur during initialization or failed retries.
  if (nextCandles.length === 0) {
    series.setData([])

    renderedSource = nextCandles
    renderedLength = 0
    renderedFirstTime = null
    renderedLast = null

    // The first valid dataset must initialize its visible range.
    needsInitialRange = true

    updateLivePriceLine()
    return
  }

  // Incremental updates for the existing candle array.
  if (
    renderedSource === nextCandles &&
    !needsInitialRange
  ) {
    if (nextCandles.length > renderedLength) {
      for (
        let index = renderedLength;
        index < nextCandles.length;
        index++
      ) {
        series.update(
          toChartCandle(nextCandles[index]),
        )
      }
    } else if (
      nextCandles.length === renderedLength
    ) {
      const last =
        nextCandles[nextCandles.length - 1]

      if (
        !renderedLast ||
        !isSameCandle(renderedLast, last)
      ) {
        series.update(toChartCandle(last))
      }
    } else {
      series.setData(toChartData(nextCandles))
    }

    renderedLength = nextCandles.length

    renderedFirstTime = nextCandles[0].time

    renderedLast = {
      ...nextCandles[nextCandles.length - 1],
    }

    updateLivePriceLine()
    return
  }

  const previousFirstTime = renderedFirstTime

  const visibleRange =
    chart.timeScale().getVisibleLogicalRange()

  const previousFirstIndex =
    previousFirstTime === null
      ? -1
      : nextCandles.findIndex(
          candle => candle.time === previousFirstTime,
        )

  const isHistoryPrepended =
    previousFirstIndex > 0

  // Replace the entire dataset.
  series.setData(toChartData(nextCandles))

  if (needsInitialRange) {
    // Market changed: show the latest candles.
    setInitialVisibleRange(nextCandles.length)

    needsInitialRange = false
  } else if (
    visibleRange &&
    isHistoryPrepended
  ) {
    // Older history was added at the beginning.
    // Shift the visible logical range to preserve the same candles.
    chart.timeScale().setVisibleLogicalRange({
      from: visibleRange.from + previousFirstIndex,
      to: visibleRange.to + previousFirstIndex,
    })
  } else if (visibleRange) {
    // Same market: preserve the user's current viewport.
    chart.timeScale().setVisibleLogicalRange(
      visibleRange,
    )
  } else {
    setInitialVisibleRange(nextCandles.length)
  }

  renderedSource = nextCandles

  renderedLength = nextCandles.length

  renderedFirstTime = nextCandles[0].time

  renderedLast = {
    ...nextCandles[nextCandles.length - 1],
  }

  updateLivePriceLine()
}

/**
 * Request older history when the user approaches
 * the beginning of the currently loaded data.
 */
function onVisibleRangeChanged(
  range: { from: number; to: number } | null,
): void {
  if (
    !range ||
    props.historyLoading ||
    props.historyExhausted ||
    props.candles.length === 0
  ) {
    return
  }

  if (range.from <= HISTORY_LOAD_THRESHOLD) {
    emit('near-history-start')
  }
}

function resizeChart(): void {
  if (!chart || !chartEl.value) return

  chart.applyOptions({
    width: Math.max(
      1,
      chartEl.value.clientWidth,
    ),

    height: Math.max(
      1,
      chartEl.value.clientHeight,
    ),
  })
}

/**
 * Create the chart once.
 *
 * Symbol and timeframe changes update its data rather than
 * destroying and recreating the chart instance.
 */
function initializeChart(): void {
  if (!chartEl.value) return

  chart = createChart(chartEl.value, {
    width: Math.max(
      1,
      chartEl.value.clientWidth,
    ),

    height:
      chartEl.value.clientHeight || 500,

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
      autoScale: true,
      scaleMargins: {
        top: 0.1,
        bottom: 0.1,
      },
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
      vertTouchDrag: true,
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

  series = chart.addSeries(
    CandlestickSeries,
    {
      upColor: '#26a69a',
      downColor: '#ef5350',

      borderVisible: false,

      wickUpColor: '#26a69a',
      wickDownColor: '#ef5350',

      lastValueVisible: false,
      priceLineVisible: false,
    },
  )

  chart.timeScale().subscribeVisibleLogicalRangeChange(
    onVisibleRangeChanged,
  )

  chartCtx.set(
    chart,
    series,
    chartEl.value,
  )

  resizeObserver = new ResizeObserver(resizeChart)

  resizeObserver.observe(chartEl.value)

  renderCandles(props.candles)

  updateLivePriceLine()

  detachPriceControl = attachPriceScaleControl(
    chart,
    chartEl.value,
    {
      isFreePan: () => freePan.value,
    },
  )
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

function toggleFreePan(): void {
  freePan.value = !freePan.value

  chart?.priceScale('right').setAutoScale(
    !freePan.value,
  )
}

defineExpose({
  resetView,
  scrollToLatest,
  toggleFreePan,
})

/**
 * Watch market identity and candle data together.
 * This ensures the market key and its new candle array
 * are handled in the same rendering cycle.
 */
watch(
  () => [
    props.marketKey,
    props.candles,
  ] as const,

  ([, candles]) => {
    renderCandles(candles)
  },

  {
    flush: 'post',
  },
)

watch(
  () => props.candleRevision,
  () => {
    renderCandles(props.candles)
  },
  {
    flush: 'post',
  },
)

watch(
  () => props.livePrice,
  () => {
    updateLivePriceLine()
  },
  {
    flush: 'sync',
  },
)

onMounted(() => {
  initializeChart()
})

onBeforeUnmount(() => {
  chartCtx.clear()

  detachPriceControl?.()

  if (series && livePriceLine) {
    series.removePriceLine(livePriceLine)
  }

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
  livePriceLine = null

  renderedSource = null
  renderedLength = 0
  renderedFirstTime = null
  renderedLast = null
  renderedMarketKey = null

  needsInitialRange = true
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

.free-pan-toggle {
  position: absolute;
  top: 10px;
  left: 10px;

  z-index: 5;

  background: var(--tv-bg-secondary);
  border: 1px solid var(--tv-border-color);

  color: var(--tv-text-secondary);

  padding: 5px 10px;
  border-radius: 4px;

  font-size: 12px;
  cursor: pointer;
}

.free-pan-toggle.on {
  color: var(--tv-accent);
  border-color: var(--tv-accent);
}
</style>
