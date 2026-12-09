
<template>
  <div ref="chartEl" class="tv-chart-container" role="region" aria-label="نمودار قیمت و حجم معاملات">
    <div
      v-if="selectedRegion"
      class="region-selection"
      :style="selectionBoxStyle"
      aria-hidden="true"
    ></div>
    <div
      v-if="selectedRegion?.complete"
      class="region-actions"
      :style="selectionActionsStyle"
      data-no-chart-pan
      @pointerdown.stop
      @contextmenu.stop.prevent
    >
      <button type="button" @click.stop="zoomToSelectedRegion">بزرگ‌نمایی محدوده</button>
      <button type="button" class="secondary" @click.stop="clearSelectedRegion">لغو</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  computed,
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
  (event: 'region-selected', region: { from: number; to: number; minPrice: number; maxPrice: number }): void
  (event: 'region-zoom'): void
}>()

const chartEl = ref<HTMLElement | null>(null)

interface RegionSelection {
  left: number
  top: number
  width: number
  height: number
  from: number
  to: number
  lowPrice: number
  highPrice: number
  complete: boolean
}

interface RegionPoint {
  x: number
  y: number
  logical: number
  price: number
}

interface RegionDrag {
  pointerId: number
  startX: number
  startY: number
  startLogical: number
  startPrice: number
}

const selectedRegion = ref<RegionSelection | null>(null)
let regionDrag: RegionDrag | null = null

const selectionBoxStyle = computed(() => {
  const region = selectedRegion.value
  return region ? {
    left: `${region.left}px`,
    top: `${region.top}px`,
    width: `${region.width}px`,
    height: `${region.height}px`,
  } : {}
})

const selectionActionsStyle = computed(() => {
  const region = selectedRegion.value
  if (!region) return {}
  const width = chartEl.value?.clientWidth ?? 200
  const height = chartEl.value?.clientHeight ?? 50
  return {
    left: `${Math.max(8, Math.min(region.left, width - 190))}px`,
    top: `${Math.max(8, Math.min(region.top + region.height + 8, height - 42))}px`,
  }
})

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
    clearSelectedRegion()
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

  chartEl.value.addEventListener('pointerdown', onRegionPointerDown)
  window.addEventListener('pointermove', onRegionPointerMove, { passive: false })
  window.addEventListener('pointerup', onRegionPointerUp)
  window.addEventListener('pointercancel', cancelRegionDrag)
  window.addEventListener('blur', cancelRegionDrag)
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


function getRegionPoint(event: PointerEvent, clampToPlot = false): RegionPoint | null {
  if (!chart || !series || !chartEl.value) return null

  const rect = chartEl.value.getBoundingClientRect()
  const timeScale = chart.timeScale()
  const maxX = Math.min(timeScale.width(), chartEl.value.clientWidth)
  const maxY = Math.max(1, chartEl.value.clientHeight - timeScale.height())
  let x = event.clientX - rect.left
  let y = event.clientY - rect.top

  if (clampToPlot) {
    x = Math.max(0, Math.min(maxX, x))
    y = Math.max(0, Math.min(maxY, y))
  } else if (x < 0 || x > maxX || y < 0 || y > maxY) {
    return null
  }

  const logical = timeScale.coordinateToLogical(x)
  const price = series.coordinateToPrice(y)
  if (
    logical === null ||
    price === null ||
    !Number.isFinite(logical) ||
    !Number.isFinite(price)
  ) return null

  return { x, y, logical, price }
}

function updateRegion(point: RegionPoint): void {
  if (!regionDrag || !selectedRegion.value) return

  const drag = regionDrag
  const left = Math.min(drag.startX, point.x)
  const top = Math.min(drag.startY, point.y)
  selectedRegion.value = {
    ...selectedRegion.value,
    left,
    top,
    width: Math.abs(point.x - drag.startX),
    height: Math.abs(point.y - drag.startY),
    from: Math.min(drag.startLogical, point.logical),
    to: Math.max(drag.startLogical, point.logical),
    lowPrice: Math.min(drag.startPrice, point.price),
    highPrice: Math.max(drag.startPrice, point.price),
  }
}

function onRegionPointerDown(event: PointerEvent): void {
  if (event.pointerType !== 'mouse' || event.button !== 2 || !chart || !series) return
  const target = event.target instanceof Element ? event.target : null
  if (target?.closest('button, input, select, textarea, [data-no-chart-pan]')) return

  const point = getRegionPoint(event)
  if (!point) return

  regionDrag = {
    pointerId: event.pointerId,
    startX: point.x,
    startY: point.y,
    startLogical: point.logical,
    startPrice: point.price,
  }
  selectedRegion.value = {
    left: point.x,
    top: point.y,
    width: 0,
    height: 0,
    from: point.logical,
    to: point.logical,
    lowPrice: point.price,
    highPrice: point.price,
    complete: false,
  }

  event.preventDefault()
  event.stopPropagation()
}

function onRegionPointerMove(event: PointerEvent): void {
  if (!regionDrag || event.pointerId !== regionDrag.pointerId) return
  const point = getRegionPoint(event, true)
  if (!point) return
  updateRegion(point)
  event.preventDefault()
}

function onRegionPointerUp(event: PointerEvent): void {
  if (!regionDrag || event.pointerId !== regionDrag.pointerId) return

  const point = getRegionPoint(event, true)
  if (point) updateRegion(point)
  regionDrag = null

  const region = selectedRegion.value
  if (
    !region ||
    !point ||
    region.width < 8 ||
    region.height < 8 ||
    region.to <= region.from ||
    region.highPrice <= region.lowPrice
  ) {
    clearSelectedRegion()
    return
  }

  selectedRegion.value = { ...region, complete: true }
  emit('region-selected', {
    from: region.from,
    to: region.to,
    minPrice: region.lowPrice,
    maxPrice: region.highPrice,
  })
  event.preventDefault()
}

function cancelRegionDrag(): void {
  if (!regionDrag) return
  regionDrag = null
  clearSelectedRegion()
}

function clearSelectedRegion(): void {
  regionDrag = null
  selectedRegion.value = null
}

function zoomToSelectedRegion(): void {
  const region = selectedRegion.value
  if (!chart || !region?.complete) return

  const timePadding = Math.max((region.to - region.from) * 0.06, 0.25)
  chart.timeScale().setVisibleLogicalRange({
    from: region.from - timePadding,
    to: region.to + timePadding,
  })

  const pricePadding = (region.highPrice - region.lowPrice) * 0.08
  const priceScale = chart.priceScale('right')
  priceScale.applyOptions({ autoScale: false })
  priceScale.setVisibleRange({
    from: region.lowPrice - pricePadding,
    to: region.highPrice + pricePadding,
  })

  emit('region-zoom')
  clearSelectedRegion()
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

  chartEl.value?.removeEventListener('pointerdown', onRegionPointerDown)
  window.removeEventListener('pointermove', onRegionPointerMove)
  window.removeEventListener('pointerup', onRegionPointerUp)
  window.removeEventListener('pointercancel', cancelRegionDrag)
  window.removeEventListener('blur', cancelRegionDrag)
  clearSelectedRegion()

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

.region-selection {
  position: absolute;
  z-index: 20;
  pointer-events: none;
  border: 1px solid #528bff;
  background: rgba(82, 139, 255, 0.16);
  box-shadow: 0 0 0 1px rgba(82, 139, 255, 0.12);
}

.region-actions {
  position: absolute;
  z-index: 21;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 5px;
  border: 1px solid var(--tv-border-color, #363b48);
  border-radius: 6px;
  background: var(--tv-surface, #171b26);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
  direction: rtl;
}

.region-actions button {
  padding: 5px 8px;
  border-radius: 4px;
  color: #fff;
  background: var(--tv-accent, #2962ff);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
}

.region-actions button.secondary {
  color: var(--tv-text-primary, #d1d4dc);
  background: transparent;
}

.region-actions button:hover {
  filter: brightness(1.12);
}

</style>
