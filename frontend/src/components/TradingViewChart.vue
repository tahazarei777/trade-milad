
<template>
  <div ref="chartEl" class="tv-chart-container" role="region" aria-label="نمودار قیمت و حجم معاملات"></div>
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
  MouseEventParams,
  IPriceLine,
  ISeriesApi,
  UTCTimestamp,
} from 'lightweight-charts'

import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  LineStyle,
  PriceScaleMode,
  HistogramSeries,
} from 'lightweight-charts'

import type { Candle } from '../types'
import type { ChartAppearanceSettings, ChartStyle } from '../types/chart-settings'

import {
  attachPriceScaleControl,
} from '../chart/interactions/priceScaleControl.ts'

interface Props {
  volume: boolean
  chartStyle: ChartStyle
  freePan: boolean
  marketKey: string
  candles: Candle[]
  candleRevision: number
  livePrice: number | null
  historyLoading: boolean
  historyExhausted: boolean
  appearance: ChartAppearanceSettings
}

const props = defineProps<Props>()

const chartCtx = useChartContextStore()

const emit = defineEmits<{
  (event: 'near-history-start'): void
  (event: 'inspect', time: number | null): void
}>()

const chartEl = ref<HTMLElement | null>(null)

const HISTORY_LOAD_THRESHOLD = 20


let detachPriceControl: (() => void) | null = null

type ChartCandle = CandlestickData<UTCTimestamp>

let chart: IChartApi | null = null

let series: ISeriesApi<'Candlestick'> | null = null

let volumeSeries: ISeriesApi<'Histogram'> | null = null
let closeSeries: ISeriesApi<'Area'> | null = null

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

function priceScaleMode(mode: ChartAppearanceSettings['priceScaleMode']): PriceScaleMode {
  if (mode === 'logarithmic') return PriceScaleMode.Logarithmic
  if (mode === 'percentage') return PriceScaleMode.Percentage
  if (mode === 'indexedTo100') return PriceScaleMode.IndexedTo100
  return PriceScaleMode.Normal
}

function crosshairMode(mode: ChartAppearanceSettings['crosshairMode']): CrosshairMode {
  if (mode === 'magnet') return CrosshairMode.Magnet
  return CrosshairMode.Normal
}
const CLOSE_COLOR = '#787B86'

function candleTime(candle: Candle): UTCTimestamp {
  return Math.floor(candle.time > 10_000_000_000 ? candle.time / 1000 : candle.time) as UTCTimestamp
}

function toChartCandle(candle: Candle): ChartCandle {
  return {
    time: candleTime(candle),
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  }
}

function toVolumeBar(candle: Candle) {
  return {
    time: candleTime(candle),
    value: candle.volume,
    color: (candle.close >= candle.open ? props.appearance.upColor : props.appearance.downColor) + '70',
  }
}

function setSeriesData(candles: Candle[]) {
  series?.setData(candles.map(toChartCandle))
  volumeSeries?.setData(candles.map(toVolumeBar))
  closeSeries?.setData(candles.map(toClosePoint))
}

function toClosePoint(candle: Candle) { return { time: candleTime(candle), value: candle.close } }

function applyChartStyle() {
  if (!chart || !series) return
  const { upColor, downColor } = props.appearance
  const isCloseChart = props.chartStyle === 'line' || props.chartStyle === 'area'
  // Keep the OHLC series attached so drawings and crosshair inspection survive style changes.
  series.applyOptions({
    upColor: isCloseChart || props.chartStyle === 'hollow' ? 'transparent' : upColor,
    downColor: isCloseChart ? 'transparent' : downColor,
    borderVisible: props.chartStyle === 'hollow', borderUpColor: upColor, borderDownColor: downColor,
    wickVisible: !isCloseChart, wickUpColor: upColor, wickDownColor: downColor,
    autoscaleInfoProvider: isCloseChart ? () => null : null,
  })
  if (isCloseChart) {
    const options = {
      lineColor: '#528bff', lineWidth: 2 as const,
      topColor: props.chartStyle === 'area' ? 'rgba(41,98,255,.42)' : 'transparent',
      bottomColor: 'transparent', priceLineVisible: false, lastValueVisible: false,
      priceFormat: series.options().priceFormat,
    }
    if (closeSeries) closeSeries.applyOptions(options)
    else {
      closeSeries = chart.addSeries(AreaSeries, options)
      closeSeries.setData(props.candles.map(toClosePoint))
      closeSeries.setSeriesOrder(0)
    }
  } else if (closeSeries) {
    chart.removeSeries(closeSeries)
    closeSeries = null
  }
}

function updateBar(candle: Candle) {
  series?.update(toChartCandle(candle))
  volumeSeries?.update(toVolumeBar(candle))
  closeSeries?.update(toClosePoint(candle))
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
    first.close === second.close &&
    first.volume === second.volume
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
    ? props.appearance.upColor
    : props.appearance.downColor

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
    title: '',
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
    dataLength - Math.max(28, Math.floor(chart.timeScale().width() / 8)),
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
    setSeriesData([])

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
      // A candle can be revised and followed by an append in the same render cycle.
      const previous = nextCandles[renderedLength - 1]
      if (previous && renderedLast && !isSameCandle(renderedLast, previous)) {
        updateBar(previous)
      }
      for (
        let index = renderedLength;
        index < nextCandles.length;
        index++
      ) {
        updateBar(nextCandles[index])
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
        updateBar(last)
      }
    } else {
      setSeriesData(nextCandles)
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
  setSeriesData(nextCandles)

  if (needsInitialRange) {
    // Market changed: show the latest candles.
    const close = nextCandles[nextCandles.length - 1].close
    const precision = close > 0 && close < 1 ? Math.min(12, 4 - Math.floor(Math.log10(close))) : 2
    series.applyOptions({ priceFormat: { type: 'price', precision, minMove: 10 ** -precision } })
    closeSeries?.applyOptions({ priceFormat: series.options().priceFormat })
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
        color: props.appearance.backgroundColor,
      },

      textColor: props.appearance.textColor,
      fontFamily: 'Roboto, Segoe UI, sans-serif',
      fontSize: 12,
    },

    grid: {
      vertLines: {
        color: props.appearance.gridColor,
        visible: props.appearance.gridVisible,
      },

      horzLines: {
        color: props.appearance.gridColor,
        visible: props.appearance.gridVisible,
      },
    },

    crosshair: {
      mode: crosshairMode(props.appearance.crosshairMode),
      vertLine: { color: props.appearance.crosshairColor, labelBackgroundColor: '#434651', visible: props.appearance.crosshairMode !== 'hidden' },
      horzLine: { color: props.appearance.crosshairColor, labelBackgroundColor: '#434651', visible: props.appearance.crosshairMode !== 'hidden' },
    },

    rightPriceScale: {
      borderColor: '#2a2e39',
      autoScale: true,
      mode: priceScaleMode(props.appearance.priceScaleMode),
      scaleMargins: {
        top: 0.08,
        bottom: props.volume ? 0.24 : 0.08,
      },
    },

    timeScale: {
      borderColor: '#2a2e39',
      timeVisible: props.appearance.timeVisible,
      secondsVisible: props.appearance.secondsVisible,
      rightOffset: props.appearance.rightOffset,
      barSpacing: props.appearance.barSpacing,
    },

    handleScroll: {
      mouseWheel: true,
      // Mouse dragging is handled by attachPriceScaleControl so left and
      // right button gestures have identical, predictable chart-pan behavior.
      pressedMouseMove: false,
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
      lastValueVisible: false,
      priceLineVisible: false,
    },
  )

  volumeSeries = chart.addSeries(HistogramSeries, {
    priceScaleId: 'volume', priceFormat: { type: 'volume' },
    lastValueVisible: false, priceLineVisible: false, visible: props.volume,
  })
  applyChartStyle()
  volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.83, bottom: 0 } })
  chart.subscribeCrosshairMove(inspectCandle)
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
      isFreePan: () => props.freePan,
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

function inspectCandle(event: MouseEventParams) {
  emit('inspect', series && event.seriesData.has(series) && typeof event.time === 'number' ? event.time : null)
}

function zoom(factor: number) {
  const scale = chart?.timeScale()
  const range = scale?.getVisibleLogicalRange()
  if (!range || !scale) return
  const width = Math.max(5, (range.to - range.from) * factor)
  scale.setVisibleLogicalRange({ from: range.to - width, to: range.to })
}

watch(() => props.freePan, free => chart?.priceScale('right').setAutoScale(!free))
watch(() => props.volume, visible => {
  volumeSeries?.applyOptions({ visible })
  series?.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: visible ? 0.24 : 0.08 } })
})
watch(() => props.chartStyle, applyChartStyle)
watch(() => ({ ...props.appearance }), (appearance, previous) => {
  chart?.applyOptions({
    layout: { background: { type: ColorType.Solid, color: appearance.backgroundColor }, textColor: appearance.textColor },
    grid: { vertLines: { color: appearance.gridColor, visible: appearance.gridVisible }, horzLines: { color: appearance.gridColor, visible: appearance.gridVisible } },
    crosshair: { mode: crosshairMode(appearance.crosshairMode), vertLine: { color: appearance.crosshairColor, visible: appearance.crosshairMode !== 'hidden' }, horzLine: { color: appearance.crosshairColor, visible: appearance.crosshairMode !== 'hidden' } },
    timeScale: {
      ...(previous.rightOffset !== appearance.rightOffset && { rightOffset: appearance.rightOffset }),
      ...(previous.barSpacing !== appearance.barSpacing && { barSpacing: appearance.barSpacing }),
      timeVisible: appearance.timeVisible, secondsVisible: appearance.secondsVisible,
    },
  })
  chart?.priceScale('right').applyOptions({ mode: priceScaleMode(appearance.priceScaleMode) })
  if (previous.upColor !== appearance.upColor || previous.downColor !== appearance.downColor) {
    applyChartStyle()
    volumeSeries?.setData(props.candles.map(toVolumeBar))
  }
  updateLivePriceLine()
})

function showPeriod(from: number, to: number) {
  const first = props.candles[0]
  if (!chart || !first) return
  const start = Math.max(first.time, from)
  if (start >= to) return setInitialVisibleRange(props.candles.length)
  chart.timeScale().setVisibleRange({ from: start as UTCTimestamp, to: to as UTCTimestamp })
}

function downloadSnapshot(name: string, heatmap?: HTMLCanvasElement | null) {
  if (!chart) return
  const canvas = chart.takeScreenshot(true)
  const context = canvas.getContext('2d')
  if (context && chartEl.value) {
    const ratio = canvas.width / chartEl.value.clientWidth
    if (heatmap) context.drawImage(heatmap, 0, 0, canvas.width, canvas.height)
    context.save()
    context.scale(ratio, ratio)
    context.font = '500 14px Roboto, Segoe UI, sans-serif'
    context.fillStyle = props.appearance.textColor
    context.fillText(name.replace(/-/g, ' · '), 12, 24)
    if (heatmap) context.fillText('Data by Blockmetric', 12, 44)
    context.restore()
  }
  canvas.toBlob(blob => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.download = name + '.png'
    link.href = url
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'image/png')
}

defineExpose({
  downloadSnapshot,
  followReplay: () => chart?.timeScale().scrollToPosition(props.appearance.rightOffset, false),
  showPeriod,
  resetView,
  scrollToLatest,
  zoom,
})

/**
 * Render identity, history replacements and in-place revisions together.
 */
watch(
  () => [
    props.marketKey,
    props.candles,
    props.candleRevision,
  ] as const,

  ([, candles]) => {
    renderCandles(candles)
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
    chart.unsubscribeCrosshairMove(inspectCandle)
    chart.timeScale().unsubscribeVisibleLogicalRangeChange(
      onVisibleRangeChanged,
    )
  }

  resizeObserver?.disconnect()

  chart?.remove()

  resizeObserver = null
  chart = null
  volumeSeries = null
  closeSeries = null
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

</style>
