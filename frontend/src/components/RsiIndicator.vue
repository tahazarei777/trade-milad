<template>
  <div class="rsi-controls" dir="rtl">
    <div class="rsi-list">
      <div v-for="item in settings" :key="item.id" class="rsi-chip">
        <button class="rsi-name" type="button" :class="{ muted: !item.enabled }" :aria-pressed="item.enabled" @click="item.enabled = !item.enabled">
          <i :style="{ background: item.style.rsiColor }"></i> RSI {{ item.inputs.length }} <small>{{ item.inputs.source.toUpperCase() }}</small>
          <small v-if="item.style.showStatusLine && item.style.showRsi && readings.get(item.id) != null">{{ readings.get(item.id)?.toFixed(item.style.precision) }}</small>
        </button>
        <button class="rsi-icon" type="button" title="تنظیمات" @click="openSettings(item.id)">⚙</button>
        <button class="rsi-icon danger" type="button" title="حذف" @click="removeIndicator(item.id)">×</button>
      </div>
      <button class="add-rsi" type="button" @click="addIndicator">＋ افزودن RSI</button>
    </div>
    <template v-for="item in settings" :key="item.id">
      <p v-if="status(item)" class="indicator-status" role="status">
        {{ status(item) }}
        <button v-if="higher.get(item.inputs.timeframe)?.error" type="button" @click="retry(item)">تلاش مجدد</button>
      </p>
    </template>

    <Teleport to="body">
    <div v-if="current" class="modal-backdrop indicator-settings-backdrop" @pointerdown.self="cancelSettings" @keydown.esc.stop.prevent="cancelSettings">
      <section class="settings-modal" role="dialog" aria-modal="true" aria-labelledby="rsi-modal-title">
        <header><div><strong id="rsi-modal-title">تنظیمات RSI</strong><small>Relative Strength Index</small></div><button ref="closeButton" class="close" type="button" aria-label="بستن تنظیمات" @click="cancelSettings">×</button></header>
        <nav class="tabs">
          <button v-for="tab in tabs" :key="tab.id" :class="{ active: activeTab === tab.id }" type="button" @click="activeTab = tab.id">{{ tab.label }}</button>
        </nav>

        <div v-if="activeTab === 'inputs'" class="tab-content">
          <h4>Calculation</h4>
          <label class="row"><span>Timeframe</span><select v-model="current.inputs.timeframe" aria-label="Timeframe"><option value="chart">Chart</option><option v-if="current.inputs.timeframe !== 'chart' && !timeframes.some(tf => tf === current?.inputs.timeframe)" :value="current.inputs.timeframe" :disabled="!targetFor(current)">{{ current.inputs.timeframe }}</option><option v-for="tf in timeframes" :key="tf" :value="tf">{{ tf }}</option></select></label>
          <label class="row"><span>Gaps</span><input v-model="current.inputs.gaps" type="checkbox" :disabled="!isHigherTimeframe(current.inputs.timeframe, feed.timeframe)"></label>
          <label class="row"><span>Wait for timeframe closes</span><input v-model="current.inputs.waitForClose" type="checkbox" :disabled="!isHigherTimeframe(current.inputs.timeframe, feed.timeframe)"></label>
          <h4>RSI Settings</h4>
          <label class="row"><span>RSI Length</span><input v-model.number="current.inputs.length" type="number" min="1" max="5000"></label>
          <label class="row"><span>Source</span><select v-model="current.inputs.source"><option v-for="s in priceSources" :key="s" :value="s">{{ s.toUpperCase() }}</option></select></label>
          <label class="row"><span>Calculate Divergence</span><input v-model="current.inputs.divergence" type="checkbox"></label>
          <h4>Smoothing</h4>
          <label class="row"><span>Type</span><select v-model="current.inputs.maType" aria-label="Type" @change="changeSmoothing"><option v-for="m in maTypes" :key="m.value" :value="m.value">{{ m.label }}</option></select></label>
          <label class="row" :class="{ disabled: current.inputs.maType === 'none' }"><span>Length</span><input v-model.number="current.inputs.maLength" type="number" min="1" max="5000" :disabled="current.inputs.maType === 'none'"></label>
          <label class="row" :class="{ disabled: current.inputs.maType !== 'sma-bb' }"><span>BB StdDev</span><input v-model.number="current.inputs.bbStdDev" type="number" min="0.001" max="50" step="0.1" :disabled="current.inputs.maType !== 'sma-bb'"></label>
          <p v-if="!targetFor(current)" class="hint" role="status">تایم‌فریم ذخیره‌شده {{ current.inputs.timeframe }} برای این چارت در دسترس نیست. یک بازهٔ دیگر انتخاب کنید.</p>
          <p v-else-if="isHigherTimeframe(current.inputs.timeframe, feed.timeframe)" class="hint" dir="rtl">با فعال بودن Gaps، مقدار قطعی فقط روی کندل مربوط به بسته‌شدن تایم‌فریم بالاتر ثبت می‌شود. با برداشتن گزینهٔ انتظار، مقدار در حال تشکیل هم در پخش زنده دیده می‌شود.</p>
        </div>

        <div v-else-if="activeTab === 'style'" class="tab-content">
          <h4>Plots</h4>
          <div class="style-row"><label><input v-model="current.style.showRsi" type="checkbox"> RSI</label><input v-model="current.style.rsiColor" type="color"><select v-model.number="current.style.rsiWidth"><option :value="1">1 px</option><option :value="2">2 px</option><option :value="3">3 px</option><option :value="4">4 px</option></select><select v-model="current.style.rsiLineStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><input v-model.number="current.style.rsiOpacity" type="range" min="0" max="100" aria-label="RSI opacity"></div>
          <div class="style-row"><label><input v-model="current.style.showMa" type="checkbox" :disabled="current.inputs.maType === 'none'"> RSI-based MA</label><input v-model="current.style.maColor" type="color"><select v-model.number="current.style.maWidth"><option :value="1">1 px</option><option :value="2">2 px</option><option :value="3">3 px</option><option :value="4">4 px</option></select><select v-model="current.style.maLineStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><input v-model.number="current.style.maOpacity" type="range" min="0" max="100" aria-label="MA opacity"></div>
          <h4>Levels</h4>
          <div v-for="level in levels" :key="level.key" class="style-row">
            <label><input v-model="current.style[level.key]" type="checkbox"> {{ level.label }}</label>
            <input v-model="current.style[level.color]" type="color"><input v-model.number="current.style[level.value]" type="number" min="0" max="100" aria-label="Level value">
            <select v-model="current.style[level.line]"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select>
          </div>
          <div class="style-row"><label><input v-model="current.style.showBackground" type="checkbox"> RSI Background Fill</label><input v-model="current.style.backgroundColor" type="color"><input v-model.number="current.style.backgroundOpacity" type="range" min="0" max="100"></div><div class="style-row"><label><input v-model="current.style.showOverboughtGradient" type="checkbox"> Overbought Gradient Fill</label><input v-model="current.style.overboughtGradientColor" type="color"><input v-model.number="current.style.overboughtGradientOpacity" type="range" min="0" max="100"></div><div class="style-row"><label><input v-model="current.style.showOversoldGradient" type="checkbox"> Oversold Gradient Fill</label><input v-model="current.style.oversoldGradientColor" type="color"><input v-model.number="current.style.oversoldGradientOpacity" type="range" min="0" max="100"></div><label class="row"><span>Precision</span><select v-model.number="current.style.precision"><option v-for="p in 9" :key="p" :value="p-1">{{ p-1 }}</option></select></label><label class="row"><span>Price scale labels</span><input v-model="current.style.showScaleLabels" type="checkbox"></label><label class="row"><span>Status line values</span><input v-model="current.style.showStatusLine" type="checkbox"></label>
          <h4>Bollinger Bands</h4>
          <div class="style-row"><label><input v-model="current.style.showBollinger" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb'"> Bollinger Bands</label><input v-model="current.style.bbColor" type="color"><select v-model.number="current.style.bbWidth"><option :value="1">1 px</option><option :value="2">2 px</option><option :value="3">3 px</option></select><select v-model="current.style.bbLineStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><input v-model.number="current.style.bbLineOpacity" type="range" min="0" max="100" aria-label="Bollinger opacity"></div><div class="style-row"><label><input v-model="current.style.showUpperBollinger" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb' || !current.style.showBollinger"> Upper Bollinger Band</label><input v-model="current.style.bbColor" type="color"><span></span></div><div class="style-row"><label><input v-model="current.style.showLowerBollinger" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb' || !current.style.showBollinger"> Lower Bollinger Band</label><input v-model="current.style.bbColor" type="color"><span></span></div>
          <div class="style-row"><label><input v-model="current.style.showBbFill" type="checkbox" :disabled="current.inputs.maType !== 'sma-bb'"> BB Background</label><input v-model.number="current.style.bbOpacity" type="range" min="0" max="100"></div>
        </div>

        <div v-else class="tab-content">
          <h4>Visibility</h4><p class="hint">نمایش RSI را برای دسته‌های تایم‌فریم کنترل کن.</p>
          <div class="visibility">
            <label v-for="v in visibilityOptions" :key="v.key"><input v-model="current.visibility[v.key]" type="checkbox">{{ v.label }}</label>
          </div>
        </div>
        <footer><button type="button" class="reset" @click="resetCurrent">Defaults</button><span></span><button type="button" class="cancel" @click="cancelSettings">Cancel</button><button type="button" class="done" :disabled="!validDraft" @click="applySettings">OK</button></footer>
      </section>
    </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowReactive, toRaw, watch } from 'vue'
import { LineSeries, createSeriesMarkers } from 'lightweight-charts'
import type { AutoscaleInfo, IChartApi, ISeriesApi, SeriesMarker, Time, UTCTimestamp } from 'lightweight-charts'
import { createRsi, priceSources, timeframeGroup, validLength } from '../chart/indicators/calculations'
import type { Divergence, IndicatorFeed, RsiInputs, VisibilityKey } from '../chart/indicators/calculations'
import { openHigherCandles, type HigherCandles } from '../chart/indicators/higher_candles'
import { IndicatorPlot, lineStyle, withOpacity } from '../chart/indicators/plots'
import { RsiDecoration, type DivergenceSegment } from '../chart/indicators/rsi_decoration'
import { closeTime, firstChartClose, higherIndexAt, indicatorTimeframes, isHigherTimeframe, nativeTimeframe } from '../chart/indicators/timeframes'
import { autosaveChartSettings, databaseSetting } from '../services/chart-settings.service'
import { useChartContextStore } from '../stores/chart_context_store'
import type { Candle } from '../types'

interface Settings {
  id: string
  enabled: boolean
  inputs: RsiInputs & { timeframe: string; gaps: boolean; waitForClose: boolean }
  style: {
    showRsi: boolean; rsiColor: string; rsiWidth: number; rsiLineStyle: string; rsiOpacity: number
    showMa: boolean; maColor: string; maWidth: number; maLineStyle: string; maOpacity: number
    showUpper: boolean; upperValue: number; upperColor: string; upperLine: string
    showMiddle: boolean; middleValue: number; middleColor: string; middleLine: string
    showLower: boolean; lowerValue: number; lowerColor: string; lowerLine: string
    showBackground: boolean; backgroundColor: string; backgroundOpacity: number
    showOverboughtGradient: boolean; overboughtGradientColor: string; overboughtGradientOpacity: number
    showOversoldGradient: boolean; oversoldGradientColor: string; oversoldGradientOpacity: number
    showScaleLabels: boolean; showStatusLine: boolean; precision: number
    showBollinger: boolean; showUpperBollinger: boolean; showLowerBollinger: boolean
    bbColor: string; bbWidth: number; bbLineStyle: string; bbLineOpacity: number; showBbFill: boolean; bbOpacity: number
  }
  visibility: Record<VisibilityKey, boolean>
}
type PlotKey = 'rsi' | 'average' | 'upper' | 'lower'
type Line = ISeriesApi<'Line'>
interface Instance {
  inputs: Settings['inputs']
  calculation: ReturnType<typeof createRsi>
  plots: Record<PlotKey, IndicatorPlot>
  levels: ReturnType<Line['createPriceLine']>[]
  markers: ReturnType<typeof createSeriesMarkers<Time>>
  decoration: RsiDecoration
  signals: { index: number; signal: Divergence }[]
  signalHorizon: number
  renderedSignals: number
  chartCandles?: Candle[]
  dirty: boolean
}

const props = defineProps<{ feed: IndicatorFeed }>()
const context = useChartContextStore()
const maTypes = [
  { value: 'none', label: 'None' }, { value: 'sma', label: 'SMA' },
  { value: 'sma-bb', label: 'SMA + Bollinger Bands' }, { value: 'ema', label: 'EMA' },
  { value: 'rma', label: 'SMMA (RMA)' }, { value: 'wma', label: 'WMA' }, { value: 'vwma', label: 'VWMA' },
] as const
const tabs = [{ id: 'inputs', label: 'Inputs' }, { id: 'style', label: 'Style' }, { id: 'visibility', label: 'Visibility' }] as const
const visibilityOptions: Array<{ key: VisibilityKey; label: string }> = [
  { key: 'seconds', label: 'Seconds' }, { key: 'minutes', label: 'Minutes' }, { key: 'hours', label: 'Hours' },
  { key: 'days', label: 'Days' }, { key: 'weeks', label: 'Weeks' }, { key: 'months', label: 'Months' },
  { key: 'ranges', label: 'Ranges' },
]
const levels = [
  { key: 'showUpper', color: 'upperColor', line: 'upperLine', value: 'upperValue', label: 'Upper Band' },
  { key: 'showMiddle', color: 'middleColor', line: 'middleLine', value: 'middleValue', label: 'Middle Band' },
  { key: 'showLower', color: 'lowerColor', line: 'lowerLine', value: 'lowerValue', label: 'Lower Band' },
] as const

function defaults(id: string): Settings {
  return {
    id, enabled: true,
    inputs: { timeframe: 'chart', gaps: true, waitForClose: true, length: 14, source: 'close', divergence: false, maType: 'sma', maLength: 14, bbStdDev: 2 },
    style: {
      showRsi: true, rsiColor: '#7e57c2', rsiWidth: 2, rsiLineStyle: 'solid', rsiOpacity: 100,
      showMa: true, maColor: '#f5a623', maWidth: 2, maLineStyle: 'solid', maOpacity: 100,
      showUpper: true, upperValue: 70, upperColor: '#787b86', upperLine: 'solid',
      showMiddle: true, middleValue: 50, middleColor: '#787b86', middleLine: 'dotted',
      showLower: true, lowerValue: 30, lowerColor: '#787b86', lowerLine: 'solid',
      showBackground: true, backgroundColor: '#7e57c2', backgroundOpacity: 8,
      showOverboughtGradient: true, overboughtGradientColor: '#089981', overboughtGradientOpacity: 35,
      showOversoldGradient: true, oversoldGradientColor: '#f23645', oversoldGradientOpacity: 35,
      showScaleLabels: true, showStatusLine: true, precision: 2,
      showBollinger: true, showUpperBollinger: true, showLowerBollinger: true,
      bbColor: '#26a69a', bbWidth: 1, bbLineStyle: 'solid', bbLineOpacity: 100, showBbFill: true, bbOpacity: 8,
    },
    visibility: { seconds: true, minutes: true, hours: true, days: true, weeks: true, months: true, ranges: true },
  }
}

function loadSettings(): Settings[] {
  const saved = databaseSetting<{ items: Settings[] }>('indicators:rsi')?.items
  if (!Array.isArray(saved)) return []
  return saved.map(item => {
    const base = defaults(item.id || crypto.randomUUID())
    const inputs = { ...base.inputs, ...item.inputs }
    inputs.timeframe = nativeTimeframe(inputs.timeframe)
    if (!validLength(inputs.length)) inputs.length = base.inputs.length
    if (!validLength(inputs.maLength)) inputs.maLength = base.inputs.maLength
    if (!priceSources.includes(inputs.source)) inputs.source = base.inputs.source
    if (!maTypes.some(type => type.value === inputs.maType)) inputs.maType = base.inputs.maType
    if (!validDeviation(inputs.bbStdDev)) inputs.bbStdDev = base.inputs.bbStdDev
    return { ...base, ...item, inputs, style: { ...base.style, ...item.style }, visibility: { ...base.visibility, ...item.visibility } }
  })
}

const settings = ref(loadSettings())
const current = ref<Settings | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
const activeTab = ref<typeof tabs[number]['id']>('inputs')
const timeframes = computed(() => indicatorTimeframes.filter(frame => isHigherTimeframe(frame, props.feed.timeframe)))
const validDraft = computed(() => {
  const draft = current.value
  if (!draft || !targetFor(draft)) return false
  const { inputs, style } = draft
  return validLength(inputs.length) && validLength(inputs.maLength) && validDeviation(inputs.bbStdDev) &&
    levels.every(level => Number.isFinite(style[level.value]) && style[level.value] >= 0 && style[level.value] <= 100)
})
const instances = new Map<string, Instance>()
const higher = shallowReactive(new Map<string, HigherCandles>())
const readings = shallowReactive(new Map<string, number | null>())
let chart: IChartApi | null = null
let marketKey = ''

function validDeviation(value: number) {
  return Number.isFinite(value) && value >= 0.001 && value <= 50
}

function targetFor(item: Settings): string | null {
  const chartFrame = props.feed.timeframe
  const target = item.inputs.timeframe
  if (target === 'chart' || target === chartFrame) return chartFrame
  return isHigherTimeframe(target, chartFrame) ? target : null
}

function createInstance(api: IChartApi, item: Settings): Instance {
  const pane = api.addPane()
  const rsi = pane.addSeries(LineSeries, {
    priceLineVisible: false,
    autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
      const info = original()
      return { ...info, priceRange: { minValue: Math.min(0, info?.priceRange?.minValue ?? 0), maxValue: Math.max(100, info?.priceRange?.maxValue ?? 100) } }
    },
  })
  const plots = {
    rsi: new IndicatorPlot(rsi),
    average: new IndicatorPlot(pane.addSeries(LineSeries, { priceLineVisible: false })),
    upper: new IndicatorPlot(pane.addSeries(LineSeries, { priceLineVisible: false })),
    lower: new IndicatorPlot(pane.addSeries(LineSeries, { priceLineVisible: false })),
  }
  const decoration = new RsiDecoration(api, rsi)
  rsi.attachPrimitive(decoration)
  rsi.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.07, bottom: 0.07 } })
  pane.setHeight(145)
  const priceLevels = levels.map(level => rsi.createPriceLine({ price: item.style[level.value], lineWidth: 1 }))
  return {
    inputs: { ...item.inputs }, calculation: createRsi({ ...item.inputs }), plots, levels: priceLevels,
    markers: createSeriesMarkers<Time>(rsi, []), decoration, signals: [], signalHorizon: -1, renderedSignals: 0, dirty: true,
  }
}

function configureStyle(instance: Instance, { style, inputs }: Settings) {
  const { plots, decoration } = instance
  const format = { type: 'price' as const, precision: style.precision, minMove: 10 ** -style.precision }
  const bbActive = inputs.maType === 'sma-bb'
  const specs = [
    { plot: plots.rsi, show: style.showRsi, color: style.rsiColor, width: style.rsiWidth, line: style.rsiLineStyle, opacity: style.rsiOpacity, title: 'RSI' },
    { plot: plots.average, show: style.showMa && inputs.maType !== 'none', color: style.maColor, width: style.maWidth, line: style.maLineStyle, opacity: style.maOpacity, title: 'RSI-based MA' },
    { plot: plots.upper, show: bbActive && style.showBollinger && style.showUpperBollinger, color: style.bbColor, width: style.bbWidth, line: style.bbLineStyle, opacity: style.bbLineOpacity, title: 'Upper Bollinger Band' },
    { plot: plots.lower, show: bbActive && style.showBollinger && style.showLowerBollinger, color: style.bbColor, width: style.bbWidth, line: style.bbLineStyle, opacity: style.bbLineOpacity, title: 'Lower Bollinger Band' },
  ]
  for (const spec of specs) {
    if (spec.show && !spec.plot.series.options().visible) spec.plot.invalidate()
    spec.plot.series.applyOptions({
      color: withOpacity(spec.color, spec.opacity),
      lineWidth: Math.min(4, Math.max(1, spec.width)) as 1 | 2 | 3 | 4,
      lineStyle: lineStyle(spec.line),
      lineVisible: spec.show,
      visible: spec.plot === plots.rsi || spec.show,
      crosshairMarkerVisible: spec.show,
      lastValueVisible: spec.show && style.showScaleLabels,
      title: spec.show && style.showStatusLine ? spec.title : '',
      priceFormat: format,
    })
  }
  instance.levels.forEach((line, index) => {
    const level = levels[index]
    line.applyOptions({
      price: style[level.value], color: style[level.color], lineStyle: lineStyle(style[level.line]),
      axisLabelVisible: style.showScaleLabels && style[level.key], lineVisible: style[level.key],
    })
  })
  decoration.style = {
    upper: style.upperValue, lower: style.lowerValue,
    background: style.showBackground ? withOpacity(style.backgroundColor, style.backgroundOpacity) : '',
    bands: bbActive && style.showBbFill ? withOpacity(style.bbColor, style.bbOpacity) : '',
    overbought: style.showOverboughtGradient ? withOpacity(style.overboughtGradientColor, style.overboughtGradientOpacity) : '',
    oversold: style.showOversoldGradient ? withOpacity(style.oversoldGradientColor, style.oversoldGradientOpacity) : '',
  }
  decoration.invalidate()
}

function removeInstance(id: string) {
  const instance = instances.get(id)
  if (!instance) return
  for (const plot of Object.values(instance.plots)) {
    try { chart?.removeSeries(plot.series) } catch { /* The chart can be disposed first. */ }
  }
  instances.delete(id)
  readings.delete(id)
}

function configure() {
  const nextChart = context.chart as IChartApi | null
  const { timeframe, marketKey: nextMarket } = props.feed
  if (chart !== nextChart || marketKey !== nextMarket) {
    for (const id of instances.keys()) removeInstance(id)
    if (marketKey !== nextMarket) {
      for (const source of higher.values()) source.stop()
      higher.clear()
    }
    chart = nextChart
    marketKey = nextMarket
  }
  const group = timeframeGroup(timeframe)
  const visible = settings.value.filter(item => item.enabled && item.visibility[group] && targetFor(item))
  const targets = new Set(visible.map(item => targetFor(item)).filter(target => target && target !== timeframe))

  for (const [target, data] of higher) {
    if (!targets.has(target)) {
      data.stop()
      higher.delete(target)
    }
  }
  for (const id of instances.keys()) {
    if (!visible.some(item => item.id === id)) removeInstance(id)
  }
  if (!chart || !marketKey) return
  for (const item of visible) {
    const target = targetFor(item)
    if (target && target !== timeframe && !higher.has(target)) higher.set(target, openHigherCandles(marketKey, target))
    let instance = instances.get(item.id)
    if (!instance) {
      instance = createInstance(chart, item)
      instances.set(item.id, instance)
    } else if (JSON.stringify(instance.inputs) !== JSON.stringify(item.inputs)) {
      instance.inputs = { ...item.inputs }
      instance.calculation = createRsi(instance.inputs)
      instance.dirty = true
    }
    configureStyle(instance, item)
  }
  updateCoverage()
  updateData()
}

function updateCoverage() {
  const oldest = props.feed.candles[0]?.time
  if (oldest === undefined) return
  for (const [target, data] of higher) {
    const warmup = Math.max(...settings.value
      .filter(item => instances.has(item.id) && targetFor(item) === target)
      .map(({ inputs }) => inputs.length + (inputs.maType === 'none' ? 0 : inputs.maLength) + 250))
    if (Number.isFinite(warmup)) data.cover(oldest, warmup)
  }
}

function updateSignals(instance: Instance, closedCount: number, start: number): boolean {
  const signals = instance.signals
  let index = signals.length
  while (index > 0 && signals[index - 1].index >= start) index--
  const previousLength = signals.length
  signals.length = index
  for (let bar = start; bar < closedCount; bar++) {
    const signal = instance.calculation.values[bar]?.divergence
    if (signal) signals.push({ index: bar, signal })
  }
  return index !== previousLength || index !== signals.length
}

function renderDivergences(instance: Instance, horizon: number, higherFrame?: string) {
  const feed = props.feed
  const candles = feed.candles
  const count = feed.count ?? candles.length
  const anchor = (candle: Candle): UTCTimestamp | undefined => {
    if (!higherFrame) return candle.time as UTCTimestamp
    const end = closeTime(candle, higherFrame)
    if (end <= candles[0]?.time) return undefined
    const index = firstChartClose(feed, end)
    return index < count ? candles[index].time as UTCTimestamp : undefined
  }
  const markers: SeriesMarker<Time>[] = []
  const lines: DivergenceSegment[] = []
  for (const { index, signal } of instance.signals) {
    if (index > horizon) break
    const time = anchor(signal.to.candle)
    if (time === undefined) continue
    const bullish = signal.kind === 'bull'
    const color = bullish ? '#089981' : '#f23645'
    markers.push({ time, color, position: bullish ? 'belowBar' : 'aboveBar', shape: bullish ? 'arrowUp' : 'arrowDown', text: bullish ? 'Bull' : 'Bear' })
    const from = anchor(signal.from.candle)
    if (from !== undefined && from !== time) {
      lines.push({ from: { time: from, value: signal.from.value }, to: { time, value: signal.to.value }, color })
    }
  }
  instance.markers.setMarkers(markers.sort((a, b) => Number(a.time) - Number(b.time)))
  instance.decoration.segments = lines
  instance.decoration.invalidate()
}

function updateData() {
  const feed = props.feed
  const { candles, count = candles.length } = feed
  for (const [id, instance] of instances) {
    const { inputs, calculation, decoration, plots } = instance
    const native = higher.get(inputs.timeframe)
    const source = native?.candles ?? candles
    const sourceCount = native ? source.length : count
    const sourceStart = calculation.sync(source, sourceCount)
    const oldCount = decoration.values.length
    const reset = instance.dirty || instance.chartCandles !== candles || count < oldCount
    let start = reset ? 0 : native ? Math.min(count, Math.max(0, oldCount - 1)) : sourceStart
    const changed = source[sourceStart]
    if (native && changed) start = Math.min(start, firstChartClose(feed, closeTime(changed, inputs.timeframe)))
    instance.dirty = false
    instance.chartCandles = candles
    decoration.candles = candles
    decoration.values.length = count

    for (let index = start; index < count; index++) {
      const bar = native
        ? higherIndexAt(feed, index, source, inputs.timeframe, inputs.gaps, inputs.waitForClose)
        : index
      decoration.values[index] = calculation.values[bar] ?? null
    }
    for (const key of Object.keys(plots) as PlotKey[]) {
      const plot = plots[key]
      if (!plot.series.options().visible) continue
      plot.sync(count, start, index => {
        const value = decoration.values[index]?.[key]
        const time = candles[index].time as UTCTimestamp
        return value == null ? { time } : { time, value }
      })
    }
    readings.set(id, decoration.values[count - 1]?.rsi ?? null)

    if (!inputs.divergence && instance.renderedSignals === 0) continue
    const closedCount = sourceCount - (sourceCount > 0 && !source[sourceCount - 1].is_closed ? 1 : 0)
    const changedSignals = updateSignals(instance, closedCount, sourceStart)
    const horizon = native && count > 0
      ? higherIndexAt(feed, count - 1, source, inputs.timeframe, false, true)
      : Math.min(count, closedCount) - 1
    const crossedSignal = horizon !== instance.signalHorizon && instance.signals.some(({ index }) =>
      index > Math.min(horizon, instance.signalHorizon) && index <= Math.max(horizon, instance.signalHorizon))
    if (changedSignals || reset || crossedSignal) {
      renderDivergences(instance, horizon, native ? inputs.timeframe : undefined)
      instance.renderedSignals = instance.signals.length
    }
    instance.signalHorizon = horizon
  }
}

function addIndicator() {
  const item = defaults(crypto.randomUUID())
  settings.value.push(item)
  openSettings(item.id)
}
function openSettings(id: string) {
  const item = settings.value.find(entry => entry.id === id)
  if (!item) return
  current.value = structuredClone(toRaw(item))
  activeTab.value = 'inputs'
  void nextTick(() => closeButton.value?.focus())
}
function changeSmoothing() {
  if (!current.value) return
  const { inputs, style } = current.value
  style.showMa = inputs.maType !== 'none'
  style.showBollinger = style.showBbFill = inputs.maType === 'sma-bb'
}
function cancelSettings() {
  current.value = null
}
function applySettings() {
  const draft = current.value
  if (!draft || !validDraft.value) return
  const index = settings.value.findIndex(item => item.id === draft.id)
  if (index >= 0) settings.value[index] = draft
  cancelSettings()
}
function resetCurrent() {
  if (current.value) current.value = { ...defaults(current.value.id), enabled: current.value.enabled }
}
function removeIndicator(id: string) {
  const index = settings.value.findIndex(item => item.id === id)
  if (index >= 0) settings.value.splice(index, 1)
  if (current.value?.id === id) cancelSettings()
}
function status(item: Settings): string {
  if (!item.enabled || !item.visibility[timeframeGroup(props.feed.timeframe)]) return ''
  const target = targetFor(item)
  if (!target) return 'تایم‌فریم را در تنظیمات تغییر دهید.'
  const source = higher.get(target)
  if (source?.error) return source.error
  if (source?.loading && readings.get(item.id) == null) return 'در حال دریافت کندل‌ها'
  const candles = source ? source.candles.length : (props.feed.count ?? props.feed.candles.length)
  if (candles > 0 && !source?.loading && candles <= item.inputs.length) return 'تاریخچهٔ کافی برای محاسبهٔ RSI وجود ندارد.'
  return ''
}
function retry(item: Settings) {
  higher.get(item.inputs.timeframe)?.retry()
}

watch([() => context.chart, () => props.feed.marketKey, () => props.feed.timeframe, () => JSON.stringify(settings.value)], configure,
  { immediate: true, flush: 'post' })
watch(() => props.feed.candles[0]?.time, updateCoverage, { flush: 'post' })
watch(() => [props.feed, ...Array.from(higher.values(), data => [data.candles, data.revision])], updateData, { flush: 'post' })
watch(() => JSON.stringify(settings.value), () => {
  autosaveChartSettings('indicators:rsi', { items: settings.value })
}, { flush: 'post' })
onBeforeUnmount(() => {
  for (const source of higher.values()) source.stop()
  for (const id of instances.keys()) removeInstance(id)
})
</script>

<style scoped>
.rsi-controls { flex-direction: column; gap: 5px; }
.indicator-status { margin: 0; color: var(--tv-text-secondary); font-size: 11px; }
.indicator-status button { color: var(--tv-accent); }
.rsi-controls{display:flex;min-width:0}.rsi-list{display:flex;align-items:center;flex-wrap:wrap;gap:5px}.rsi-chip{display:inline-flex;align-items:center;border:1px solid var(--tv-border-color);border-radius:5px;background:var(--tv-bg-secondary)}.rsi-chip button,.add-rsi{height:27px;color:var(--tv-text-secondary);font-size:11px}.rsi-name{display:flex;align-items:center;gap:5px;padding:0 7px}.rsi-name i{width:7px;height:7px;border-radius:50%}.rsi-name small{font-size:9px;color:#78869b}.rsi-name.muted{opacity:.45}.rsi-icon{padding:0 6px;border-left:1px solid var(--tv-border-color)}.rsi-icon:hover,.rsi-name:hover{color:white;background:var(--tv-selected)}.rsi-icon.danger:hover{color:#f06476}.add-rsi{padding:0 9px;border:1px solid var(--tv-border-color);border-radius:5px}.add-rsi:hover{color:var(--tv-accent);background:var(--tv-selected)}
.modal-backdrop{position:fixed;inset:0;z-index:500;display:grid;place-items:center;padding:16px;background:#05080db8}.settings-modal{width:min(460px,100%);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;color:#d1d4dc;background:#191f2b;border:1px solid #394354;border-radius:10px;box-shadow:0 18px 55px #0009;direction:ltr}.settings-modal header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #303746}.settings-modal header div{display:flex;flex-direction:column;gap:3px}.settings-modal header strong{font-size:14px}.settings-modal header small,.hint{color:#8995a8;font-size:11px}.close{font-size:22px;color:#aab4c4}.tabs{display:flex;gap:4px;padding:0 14px;border-bottom:1px solid #303746}.tabs button{padding:11px 12px;color:#929db0;font-size:12px;border-bottom:2px solid transparent}.tabs button.active{color:#fff;border-bottom-color:#2962ff}.tab-content{overflow-y:auto;padding:12px 16px}.tab-content h4{margin:8px 0;padding-bottom:6px;color:#aab6c8;font-size:10px;text-transform:uppercase;border-bottom:1px solid #303746}.row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:34px;color:#c3cada;font-size:11px}.row.disabled{opacity:.4}.row input[type=number],.row select,.style-row select{width:145px;min-height:27px;padding:3px 7px;color:#e2e8f0;background:#10141c;border:1px solid #394354;border-radius:4px;font-size:11px}.row input[type=checkbox],.style-row input[type=checkbox],.visibility input{accent-color:#2962ff}.hint{line-height:1.6}.style-row{display:grid;grid-template-columns:minmax(0,1fr) 36px 76px 76px minmax(55px,1fr);align-items:center;gap:7px;min-height:38px;color:#c3cada;font-size:11px}.style-row label{display:flex;align-items:center;gap:6px}.style-row input[type=color]{width:36px;height:25px;padding:2px;background:#10141c;border:1px solid #394354;border-radius:4px}.style-row input[type=range]{width:100%}.style-row select{width:100px}.visibility{display:grid;grid-template-columns:1fr 1fr;gap:13px 10px;padding:8px 0;color:#c3cada;font-size:12px}.visibility label{display:flex;align-items:center;gap:7px}.settings-modal footer{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid #303746}.settings-modal footer span{flex:1}.settings-modal footer button{padding:7px 13px;border-radius:5px;font-size:11px}.reset,.cancel{color:#c3cada;border:1px solid #465267}.done{color:white;background:#2962ff}@media(max-width:520px){.settings-modal{max-height:92vh}.style-row{grid-template-columns:minmax(0,1fr) 34px 66px 66px minmax(42px,1fr);gap:5px}.style-row select{width:66px}}
</style>
