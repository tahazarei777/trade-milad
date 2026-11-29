<template>
  <div class="indicator-controls" dir="rtl">
    <details class="indicator-menu">
      <summary title="تنظیمات اندیکاتور RSI">RSI</summary>
      <div class="settings rsi-settings">
        <label class="main-toggle">
          <input v-model="settings.rsi.enabled" type="checkbox">
          <strong>فعال‌سازی RSI</strong>
        </label>
        <div class="fields">
          <label>دوره
            <input v-model.number="settings.rsi.period" type="number" min="2" max="200">
          </label>
          <label>اشباع خرید
            <input v-model.number="settings.rsi.overbought" type="number" min="50" max="100">
          </label>
          <label>اشباع فروش
            <input v-model.number="settings.rsi.oversold" type="number" min="0" max="50">
          </label>
        </div>
      </div>
    </details>

    <details class="indicator-menu">
      <summary title="تنظیمات میانگین متحرک ساده">SMA</summary>
      <div class="settings sma-settings">
        <section v-for="(sma, index) in settings.sma" :key="index">
          <label class="main-toggle">
            <input v-model="sma.enabled" type="checkbox">
            <strong>SMA {{ index + 1 }}</strong>
          </label>
          <div class="fields">
            <label>دوره
              <input v-model.number="sma.period" type="number" min="2" max="500">
            </label>
            <label>رنگ
              <input v-model="sma.color" type="color">
            </label>
          </div>
        </section>
        <button type="button" class="reset" @click="resetSettings">بازنشانی تنظیمات</button>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, reactive, watch } from 'vue'
import {
  LineSeries,
  LineStyle,
} from 'lightweight-charts'
import type {
  IChartApi,
  ISeriesApi,
  LineData,
  UTCTimestamp,
} from 'lightweight-charts'

import { useChartContextStore } from '../stores/chart_context_store'
import type { Candle } from '../types'

const props = defineProps<{
  candles: Candle[]
  revision: number
}>()

const chartContext = useChartContextStore()

type SmaSetting = {
  enabled: boolean
  period: number
  color: string
}

type IndicatorSettings = {
  rsi: {
    enabled: boolean
    period: number
    overbought: number
    oversold: number
  }
  sma: SmaSetting[]
}

const STORAGE_KEY = 'trade-milad-indicator-settings'

const defaults: IndicatorSettings = {
  rsi: {
    enabled: false,
    period: 14,
    overbought: 70,
    oversold: 30,
  },
  sma: [
    { enabled: false, period: 20, color: '#f5c542' },
    { enabled: false, period: 50, color: '#42a5f5' },
    { enabled: false, period: 200, color: '#e879f9' },
  ],
}

function loadSettings(): IndicatorSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return structuredClone(defaults)

    const parsed = JSON.parse(saved) as Partial<IndicatorSettings>

    return {
      rsi: { ...defaults.rsi, ...parsed.rsi },
      sma: defaults.sma.map((item, index) => ({
        ...item,
        ...(parsed.sma?.[index] ?? {}),
      })),
    }
  } catch {
    return structuredClone(defaults)
  }
}

const settings = reactive<IndicatorSettings>(loadSettings())

let activeChart: IChartApi | null = null

const smaSeries: Array<ISeriesApi<'Line'> | null> = [null, null, null]
let rsiSeries: ISeriesApi<'Line'> | null = null
let overboughtLine: ReturnType<ISeriesApi<'Line'>['createPriceLine']> | null = null
let oversoldLine: ReturnType<ISeriesApi<'Line'>['createPriceLine']> | null = null

function candleTime(candle: Candle): UTCTimestamp {
  const value = candle.time > 10_000_000_000
    ? candle.time / 1000
    : candle.time

  return Math.floor(value) as UTCTimestamp
}

function calculateSMA(
  candles: Candle[],
  period: number,
): LineData<UTCTimestamp>[] {
  if (period < 2 || candles.length < period) return []

  const result: LineData<UTCTimestamp>[] = []
  let sum = 0

  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close

    if (i >= period) {
      sum -= candles[i - period].close
    }

    if (i >= period - 1) {
      result.push({
        time: candleTime(candles[i]),
        value: sum / period,
      })
    }
  }

  return result
}

function calculateRSI(
  candles: Candle[],
  period: number,
): LineData<UTCTimestamp>[] {
  if (period < 2 || candles.length <= period) return []

  let averageGain = 0
  let averageLoss = 0

  for (let i = 1; i <= period; i++) {
    const change = candles[i].close - candles[i - 1].close

    averageGain += Math.max(change, 0)
    averageLoss += Math.max(-change, 0)
  }

  averageGain /= period
  averageLoss /= period

  const result: LineData<UTCTimestamp>[] = []

  const getRsi = () => {
    if (averageGain === 0 && averageLoss === 0) return 50
    if (averageLoss === 0) return 100

    const relativeStrength = averageGain / averageLoss
    return 100 - (100 / (1 + relativeStrength))
  }

  result.push({
    time: candleTime(candles[period]),
    value: getRsi(),
  })

  for (let i = period + 1; i < candles.length; i++) {
    const change = candles[i].close - candles[i - 1].close
    const gain = Math.max(change, 0)
    const loss = Math.max(-change, 0)

    averageGain = ((averageGain * (period - 1)) + gain) / period
    averageLoss = ((averageLoss * (period - 1)) + loss) / period

    result.push({
      time: candleTime(candles[i]),
      value: getRsi(),
    })
  }

  return result
}

function removeSeries(series: ISeriesApi<'Line'> | null) {
  if (!activeChart || !series) return

  try {
    activeChart.removeSeries(series)
  } catch {
    // The chart may already have been disposed.
  }
}

function createSmaSeries(index: number) {
  if (!activeChart || smaSeries[index]) return

  const config = settings.sma[index]

  smaSeries[index] = activeChart.addSeries(LineSeries, {
    color: config.color,
    lineWidth: 2,
    priceLineVisible: false,
    lastValueVisible: true,
    crosshairMarkerVisible: false,
    title: `SMA ${config.period}`,
  })
}

function createRsiSeries() {
  if (!activeChart || rsiSeries) return

  rsiSeries = activeChart.addSeries(
    LineSeries,
    {
      color: '#a78bfa',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      crosshairMarkerVisible: false,
      title: 'RSI',
      priceFormat: {
        type: 'custom',
        minMove: 0.01,
        formatter: (value: number) => value.toFixed(2),
      },
    },
    1,
  )

  rsiSeries.priceScale().applyOptions({
    autoScale: true,
    scaleMargins: {
      top: 0.1,
      bottom: 0.1,
    },
  })

  overboughtLine = rsiSeries.createPriceLine({
    price: settings.rsi.overbought,
    color: '#ef5350',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: true,
    title: 'OB',
  })

  oversoldLine = rsiSeries.createPriceLine({
    price: settings.rsi.oversold,
    color: '#26a69a',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: true,
    title: 'OS',
  })

  activeChart.panes()[1]?.setHeight(120)
}

function syncIndicators() {
  const chart = chartContext.chart as IChartApi | null

  if (!chart) return

  if (activeChart !== chart) {
    activeChart = chart
    smaSeries.fill(null)
    rsiSeries = null
    overboughtLine = null
    oversoldLine = null
  }

  const candles = props.candles

  settings.sma.forEach((config, index) => {
    if (!config.enabled) {
      removeSeries(smaSeries[index])
      smaSeries[index] = null
      return
    }

    createSmaSeries(index)

    const series = smaSeries[index]
    if (!series) return

    series.applyOptions({
      color: config.color,
      title: `SMA ${config.period}`,
    })

    series.setData(calculateSMA(candles, config.period))
  })

  if (!settings.rsi.enabled) {
    removeSeries(rsiSeries)
    rsiSeries = null
    overboughtLine = null
    oversoldLine = null
    return
  }

  createRsiSeries()

  if (!rsiSeries) return

  rsiSeries.setData(
    calculateRSI(candles, settings.rsi.period),
  )

  if (overboughtLine) {
    rsiSeries.removePriceLine(overboughtLine)
  }

  if (oversoldLine) {
    rsiSeries.removePriceLine(oversoldLine)
  }

  overboughtLine = rsiSeries.createPriceLine({
    price: settings.rsi.overbought,
    color: '#ef5350',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: true,
    title: 'OB',
  })

  oversoldLine = rsiSeries.createPriceLine({
    price: settings.rsi.oversold,
    color: '#26a69a',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelVisible: true,
    title: 'OS',
  })
}

function resetSettings() {
  Object.assign(settings.rsi, defaults.rsi)

  settings.sma.forEach((item, index) => {
    Object.assign(item, defaults.sma[index])
  })
}

watch(
  () => [
    props.candles,
    props.revision,
    chartContext.chart,
    JSON.stringify(settings),
  ],
  () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    syncIndicators()
  },
  {
    immediate: true,
    flush: 'post',
  },
)

onBeforeUnmount(() => {
  smaSeries.forEach(removeSeries)
  removeSeries(rsiSeries)

  smaSeries.fill(null)
  rsiSeries = null
  activeChart = null
})
</script>

<style scoped>
.indicator-controls { display: inline-flex; align-items: center; gap: 4px; flex: none; }
.indicator-menu { position: relative; color: #d1d4dc; font-size: 12px; }
.indicator-menu summary { list-style: none; display: flex; align-items: center; justify-content: center; height: 33px; min-width: 42px; padding: 0 9px; border-radius: 5px; cursor: pointer; color: #b8c2d3; font-weight: 600; user-select: none; }
.indicator-menu summary::-webkit-details-marker { display: none; }
.indicator-menu summary:hover, .indicator-menu[open] summary { color: var(--tv-accent); background: var(--tv-selected); }
.settings { position: absolute; z-index: 150; top: calc(100% + 8px); right: 0; width: 245px; max-height: 65vh; overflow-y: auto; padding: 10px; border: 1px solid var(--tv-border-color); border-radius: 9px; background: var(--tv-surface, #191f2b); box-shadow: 0 12px 32px #05080e70; }
.settings section { padding: 8px 0; border-bottom: 1px solid #303746; }
.main-toggle { display: flex; align-items: center; gap: 7px; cursor: pointer; }
.fields { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 9px; }
.fields label { display: flex; flex-direction: column; gap: 4px; color: #9ca8bc; font-size: 10px; }
.fields input[type="number"] { width: 65px; padding: 5px; color: #e5e7eb; background: #10141c; border: 1px solid #394354; border-radius: 4px; }
.fields input[type="color"] { width: 65px; height: 27px; padding: 2px; background: #10141c; border: 1px solid #394354; border-radius: 4px; }
.reset { width: 100%; margin-top: 10px; padding: 7px; color: #d1d4dc; background: #303b50; border: 0; border-radius: 4px; cursor: pointer; }
.reset:hover { background: #3d4b64; }
@media (max-width: 590px) { .settings { right: auto; left: 0; } }
</style>