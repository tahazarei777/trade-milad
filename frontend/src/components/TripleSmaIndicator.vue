<template>
  <div class="sma-controls" dir="rtl">
    <div class="sma-list">
      <div v-for="item in settings" :key="item.id" class="sma-chip">
        <button class="sma-name" type="button" :class="{ muted: !item.enabled }" @click="toggle(item)">
          <i :style="{ background: item.style.lines[0].color }"></i>
          Triple SMA
          <small>{{ item.inputs.lines.map(line => line.length).join('/') }}</small>
        </button>
        <button class="sma-icon" type="button" title="تنظیمات" @click="openSettings(item.id)">⚙</button>
        <button class="sma-icon danger" type="button" title="حذف" @click="removeIndicator(item.id)">×</button>
      </div>
      <button class="add-sma" type="button" @click="addIndicator">＋ افزودن Triple SMA</button>
    </div>

    <Teleport to="body">
    <div v-if="editing" class="modal-backdrop" @pointerdown.self="cancelSettings">
      <section class="settings-modal" role="dialog" aria-modal="true" aria-labelledby="sma-modal-title">
        <header>
          <div><strong id="sma-modal-title">تنظیمات Triple SMA</strong><small>Three Simple Moving Averages</small></div>
          <button class="close" type="button" @click="cancelSettings">×</button>
        </header>
        <nav class="tabs">
          <button v-for="tab in tabs" :key="tab.id" :class="{ active: activeTab === tab.id }" type="button" @click="activeTab = tab.id">{{ tab.label }}</button>
        </nav>

        <div v-if="activeTab === 'inputs'" class="tab-content">
          <h4>Moving Average Inputs</h4>
          <section v-for="(line, index) in current.inputs.lines" :key="index" class="line-input">
            <h5><i :style="{ background: current.style.lines[index].color }"></i> SMA {{ index + 1 }}</h5>
            <label class="row"><span>Length</span><input v-model.number="line.length" type="number" min="1" max="5000"></label>
            <label class="row"><span>Source</span><select v-model="line.source"><option v-for="source in sources" :key="source" :value="source">{{ source.toUpperCase() }}</option></select></label>
          </section>
          <p class="hint">هر سه میانگین مستقل محاسبه می‌شوند؛ طول و منبع قیمت هر خط را جداگانه تغییر بده.</p>
        </div>

        <div v-else-if="activeTab === 'style'" class="tab-content">
          <h4>Plots</h4>
          <section v-for="(line, index) in current.style.lines" :key="index" class="line-style">
            <div class="line-style-head">
              <label><input v-model="line.visible" type="checkbox"> SMA {{ index + 1 }}</label>
              <input v-model="line.color" type="color" :aria-label="'SMA ' + (index + 1) + ' color'">
            </div>
            <div class="line-style-options">
              <label>Width
                <select v-model.number="line.width"><option :value="1">1 px</option><option :value="2">2 px</option><option :value="3">3 px</option><option :value="4">4 px</option></select>
              </label>
              <label>Line
                <select v-model="line.lineStyle"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select>
              </label>
              <label class="opacity">Opacity <input v-model.number="line.opacity" type="range" min="0" max="100"><small>{{ line.opacity }}%</small></label>
            </div>
          </section>
          <h4>Display</h4>
          <label class="row"><span>Price scale labels</span><input v-model="current.style.showScaleLabels" type="checkbox"></label>
          <label class="row"><span>Status line values</span><input v-model="current.style.showStatusLine" type="checkbox"></label>
          <label class="row"><span>Precision</span><select v-model.number="current.style.precision"><option v-for="n in 9" :key="n" :value="n - 1">{{ n - 1 }}</option></select></label>
        </div>

        <div v-else class="tab-content">
          <h4>Visibility</h4>
          <p class="hint">تعیین کن Triple SMA در کدام دسته‌های تایم‌فریم نمایش داده شود.</p>
          <div class="visibility">
            <label v-for="option in visibilityOptions" :key="option.key"><input v-model="current.visibility[option.key]" type="checkbox">{{ option.label }}</label>
          </div>
        </div>
        <footer>
          <button type="button" class="reset" @click="resetCurrent">Defaults</button>
          <span></span>
          <button type="button" class="cancel" @click="cancelSettings">Cancel</button>
          <button type="button" class="done" @click="applySettings">OK</button>
        </footer>
      </section>
    </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { LineSeries, LineStyle } from 'lightweight-charts'
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts'
import type { Candle } from '../types'
import { getCachedChartSettings, saveChartSettings, syncChartSettings } from '../services/chart-settings.service'
import { useChartContextStore } from '../stores/chart_context_store'

type Source = 'open' | 'high' | 'low' | 'close' | 'hl2' | 'hlc3' | 'ohlc4' | 'hlcc4' | 'volume'
type VisibilityKey = 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'ranges'
interface LineInput { length: number; source: Source }
interface LineStyleSettings { visible: boolean; color: string; width: number; lineStyle: 'solid' | 'dashed' | 'dotted'; opacity: number }
interface Settings {
  id: string
  enabled: boolean
  inputs: { lines: [LineInput, LineInput, LineInput] }
  style: { lines: [LineStyleSettings, LineStyleSettings, LineStyleSettings]; showScaleLabels: boolean; showStatusLine: boolean; precision: number }
  visibility: Record<VisibilityKey, boolean>
}
type Plot = ISeriesApi<'Line'>
type Instance = { chart: IChartApi; lines: [Plot, Plot, Plot] }
type Point = { time: UTCTimestamp; value: number }

const props = defineProps<{ candles: Candle[]; revision: number; timeframe: string }>()
const context = useChartContextStore()
const storageKey = 'trade-milad-triple-sma-v1'
const sources: Source[] = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume']
const tabs = [{ id: 'inputs', label: 'Inputs' }, { id: 'style', label: 'Style' }, { id: 'visibility', label: 'Visibility' }] as const
const visibilityOptions: Array<{ key: VisibilityKey; label: string }> = [
  { key: 'seconds', label: 'Seconds' }, { key: 'minutes', label: 'Minutes' },
  { key: 'hours', label: 'Hours' }, { key: 'days', label: 'Days' },
  { key: 'weeks', label: 'Weeks' }, { key: 'months', label: 'Months' },
  { key: 'ranges', label: 'Ranges' },
]
const colors = ['#ff9800', '#089981', '#9c27b0'] as const

function defaults(id: string): Settings {
  return {
    id,
    enabled: true,
    inputs: { lines: [
      { length: 20, source: 'close' },
      { length: 50, source: 'close' },
      { length: 200, source: 'close' },
    ] },
    style: {
      lines: colors.map(color => ({ visible: true, color, width: 2, lineStyle: 'solid' as const, opacity: 100 })) as Settings['style']['lines'],
      showScaleLabels: true,
      showStatusLine: true,
      precision: 2,
    },
    visibility: { seconds: true, minutes: true, hours: true, days: true, weeks: true, months: true, ranges: true },
  }
}

function loadSettings(): Settings[] {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]') as Settings[]
    if (Array.isArray(stored) && stored.length) {
      return stored.map(item => {
        const base = defaults(item.id || crypto.randomUUID())
        return {
          ...base,
          ...item,
          inputs: {
            lines: base.inputs.lines.map((line, index) => ({ ...line, ...(item.inputs?.lines?.[index] || {}) })) as Settings['inputs']['lines'],
          },
          style: {
            ...base.style,
            ...item.style,
            lines: base.style.lines.map((line, index) => ({ ...line, ...(item.style?.lines?.[index] || {}) })) as Settings['style']['lines'],
          },
          visibility: { ...base.visibility, ...item.visibility },
        }
      })
    }

    // Migrate the former compact toolbar's three SMA lines into one editable instance.
    const legacy = JSON.parse(localStorage.getItem('trade-milad-indicator-settings') || 'null') as {
      sma?: Array<{ enabled?: boolean; period?: number; color?: string }>
    } | null
    if (!legacy?.sma?.some(line => line.enabled)) return []

    const item = defaults(crypto.randomUUID())
    item.inputs.lines = item.inputs.lines.map((line, index) => ({
      ...line,
      length: Math.max(1, Math.min(5000, Number(legacy.sma?.[index]?.period) || line.length)),
    })) as Settings['inputs']['lines']
    item.style.lines = item.style.lines.map((line, index) => ({
      ...line,
      visible: Boolean(legacy.sma?.[index]?.enabled),
      color: legacy.sma?.[index]?.color || line.color,
    })) as Settings['style']['lines']
    return [item]
  } catch {
    return []
  }
}

const settings = reactive<Settings[]>(loadSettings())
const instances = new Map<string, Instance>()
const editingId = reactive<{ value: string | null }>({ value: null })
const activeTab = ref<'inputs' | 'style' | 'visibility'>('inputs')
const snapshot = reactive<{ value: string }>({ value: '' })
const editing = computed(() => editingId.value !== null)
const current = computed(() => settings.find(item => item.id === editingId.value) || settings[0] || defaults(''))
const timeSeconds = (tf: string): number => {
  if (tf === 'D' || tf === '1D') return 86400
  if (tf === 'W' || tf === '1W' || tf === '1w') return 604800
  if (tf === 'M' || tf === '1M') return 2592000
  const match = tf.match(/^(\d+)(s|m|h|d|w)$/i)
  if (!match) return 60
  const value = Number(match[1])
  const unit = match[2].toLowerCase()
  return value * (unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : unit === 'd' ? 86400 : 604800)
}
function timeframeGroup(tf: string): VisibilityKey {
  if (tf === 'W' || tf === '1W' || tf === '1w') return 'weeks'
  if (tf === 'M' || tf === '1M') return 'months'
  const seconds = timeSeconds(tf)
  if (seconds < 60) return 'seconds'
  if (seconds < 3600) return 'minutes'
  if (seconds < 86400) return 'hours'
  if (seconds < 604800) return 'days'
  return 'weeks'
}
function candleTime(candle: Candle): UTCTimestamp {
  return Math.floor(candle.time > 10_000_000_000 ? candle.time / 1000 : candle.time) as UTCTimestamp
}
function sourceValue(candle: Candle, source: Source): number {
  switch (source) {
    case 'open': return candle.open
    case 'high': return candle.high
    case 'low': return candle.low
    case 'hl2': return (candle.high + candle.low) / 2
    case 'hlc3': return (candle.high + candle.low + candle.close) / 3
    case 'ohlc4': return (candle.open + candle.high + candle.low + candle.close) / 4
    case 'hlcc4': return (candle.high + candle.low + candle.close * 2) / 4
    case 'volume': return candle.volume
    default: return candle.close
  }
}
function calculateSma(candles: Candle[], length: number, source: Source): Point[] {
  if (!Number.isInteger(length) || length < 1 || candles.length < length) return []
  const values = candles.map(candle => sourceValue(candle, source))
  const output: Point[] = []
  let sum = 0
  for (let index = 0; index < values.length; index++) {
    sum += values[index]
    if (index >= length) sum -= values[index - length]
    if (index >= length - 1) {
      output.push({ time: candleTime(candles[index]), value: sum / length })
    }
  }
  return output
}
function toLineStyle(style: LineStyleSettings['lineStyle']): LineStyle {
  if (style === 'dashed') return LineStyle.Dashed
  if (style === 'dotted') return LineStyle.Dotted
  return LineStyle.Solid
}
function colorWithOpacity(hex: string, opacity: number): string {
  const raw = hex.replace('#', '')
  const normalized = raw.length === 3 ? raw.split('').map(part => part + part).join('') : raw
  const value = Number.parseInt(normalized, 16)
  if (!Number.isFinite(value)) return hex
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${Math.max(0, Math.min(100, opacity)) / 100})`
}
function createInstance(chart: IChartApi, item: Settings): Instance {
  const lines = item.style.lines.map((style, index) => chart.addSeries(LineSeries, {
    color: colorWithOpacity(style.color, style.opacity),
    lineWidth: style.width as 1 | 2 | 3 | 4,
    lineStyle: toLineStyle(style.lineStyle),
    priceLineVisible: false,
    lastValueVisible: item.style.showScaleLabels,
    crosshairMarkerVisible: true,
    title: item.style.showStatusLine ? `SMA ${index + 1}` : '',
    priceFormat: { type: 'price', precision: item.style.precision, minMove: 10 ** -item.style.precision },
  })) as [Plot, Plot, Plot]
  return { chart, lines }
}
function sync(item: Settings, chart: IChartApi): void {
  let instance = instances.get(item.id)
  if (instance && instance.chart !== chart) {
    instance.lines.forEach(line => { try { instance?.chart.removeSeries(line) } catch { /* chart already disposed */ } })
    instances.delete(item.id)
    instance = undefined
  }
  if (!instance) {
    instance = createInstance(chart, item)
    instances.set(item.id, instance)
  }
  const visible = item.enabled && item.visibility[timeframeGroup(props.timeframe)]
  item.inputs.lines.forEach((input, index) => {
    const style = item.style.lines[index]
    const line = instance?.lines[index]
    if (!line) return
    line.setData(visible && style.visible ? calculateSma(props.candles, input.length, input.source) : [])
    line.applyOptions({
      color: colorWithOpacity(style.color, style.opacity),
      lineWidth: style.width as 1 | 2 | 3 | 4,
      lineStyle: toLineStyle(style.lineStyle),
      visible: visible && style.visible,
      lastValueVisible: item.style.showScaleLabels,
      title: item.style.showStatusLine ? `SMA ${index + 1}` : '',
      priceFormat: { type: 'price', precision: item.style.precision, minMove: 10 ** -item.style.precision },
    })
  })
}
function removeSeries(id: string): void {
  const instance = instances.get(id)
  if (!instance) return
  instance.lines.forEach(line => { try { instance?.chart.removeSeries(line) } catch { /* chart already disposed */ } })
  instances.delete(id)
}
function syncAll(): void {
  const chart = context.chart as IChartApi | null
  if (!chart) return
  settings.forEach(item => {
    if (item.enabled || instances.has(item.id)) sync(item, chart)
  })
  for (const id of [...instances.keys()]) {
    if (!settings.some(item => item.id === id)) removeSeries(id)
  }
}
function toggle(item: Settings): void {
  item.enabled = !item.enabled
}
function addIndicator(): void {
  const item = defaults(crypto.randomUUID())
  settings.push(item)
  snapshot.value = ''
  editingId.value = item.id
  activeTab.value = 'inputs'
}
function openSettings(id: string): void {
  const item = settings.find(entry => entry.id === id)
  if (!item) return
  snapshot.value = JSON.stringify(item)
  editingId.value = id
  activeTab.value = 'inputs'
}
function cancelSettings(): void {
  const id = editingId.value
  const index = settings.findIndex(entry => entry.id === id)
  const item = index >= 0 ? settings[index] : undefined
  if (item && snapshot.value) {
    try { Object.assign(item, JSON.parse(snapshot.value) as Settings) } catch { /* invalid snapshot */ }
  } else if (item) {
    removeSeries(id as string)
    settings.splice(index, 1)
  }
  editingId.value = null
  snapshot.value = ''
}
function applySettings(): void {
  editingId.value = null
  snapshot.value = ''
}
function resetCurrent(): void {
  if (current.value.id) Object.assign(current.value, defaults(current.value.id))
}
function removeIndicator(id: string): void {
  removeSeries(id)
  const index = settings.findIndex(item => item.id === id)
  if (index >= 0) settings.splice(index, 1)
  if (editingId.value === id) {
    editingId.value = null
    snapshot.value = ''
  }
}
watch(
  () => [props.candles, props.revision, props.timeframe, context.chart, JSON.stringify(settings)] as const,
  () => {
    localStorage.setItem(storageKey, JSON.stringify(settings))
    syncAll()
  },
  { immediate: true, flush: 'post' },
)
watch(() => JSON.stringify(settings), () => {
  void saveChartSettings('indicators:triple-sma', JSON.parse(JSON.stringify(settings)) as Settings[])
    .catch(error => console.warn('[settings] Triple SMA sync queued for retry', error))
}, { flush: 'post' })
onMounted(async () => {
  try {
    await syncChartSettings((settingKey, document) => {
      if (settingKey !== 'indicators:triple-sma' || !Array.isArray(document.settings)) return
      const restored = (document.settings as Settings[]).map(item => {
        const base = defaults(item.id || crypto.randomUUID())
        return {
          ...base,
          ...item,
          inputs: { lines: base.inputs.lines.map((line, index) => ({ ...line, ...(item.inputs?.lines?.[index] || {}) })) as Settings['inputs']['lines'] },
          style: { ...base.style, ...item.style, lines: base.style.lines.map((line, index) => ({ ...line, ...(item.style?.lines?.[index] || {}) })) as Settings['style']['lines'] },
          visibility: { ...base.visibility, ...item.visibility },
        }
      })
      settings.splice(0, settings.length, ...restored)
    })
    if (!getCachedChartSettings<Settings[]>('indicators:triple-sma')) {
      await saveChartSettings('indicators:triple-sma', JSON.parse(JSON.stringify(settings)) as Settings[])
    }
  } catch (error) {
    console.warn('[settings] Triple SMA remote settings unavailable; local settings remain active', error)
  }
})
onBeforeUnmount(() => {
  for (const id of [...instances.keys()]) removeSeries(id)
})
</script>

<style scoped>
.sma-controls { display: flex; min-width: 0; }
.sma-list { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; }
.sma-chip { display: inline-flex; align-items: center; border: 1px solid var(--tv-border-color); border-radius: 5px; background: var(--tv-bg-secondary); }
.sma-chip button, .add-sma { height: 27px; color: var(--tv-text-secondary); font-size: 11px; }
.sma-name { display: flex; align-items: center; gap: 5px; padding: 0 7px; }
.sma-name i, .line-style-head i { width: 7px; height: 7px; border-radius: 50%; }
.sma-name small { font-size: 9px; color: #78869b; }
.sma-name.muted { opacity: .45; }
.sma-icon { padding: 0 6px; border-left: 1px solid var(--tv-border-color); }
.sma-icon:hover, .sma-name:hover { color: white; background: var(--tv-selected); }
.sma-icon.danger:hover { color: #f06476; }
.add-sma { padding: 0 9px; border: 1px solid var(--tv-border-color); border-radius: 5px; }
.add-sma:hover { color: var(--tv-accent); background: var(--tv-selected); }
.modal-backdrop { position: fixed; inset: 0; z-index: 500; display: grid; place-items: center; padding: 16px; background: #05080db8; }
.settings-modal { width: min(460px, 100%); max-height: 88vh; display: flex; flex-direction: column; overflow: hidden; color: #d1d4dc; background: #191f2b; border: 1px solid #394354; border-radius: 10px; box-shadow: 0 18px 55px #0009; direction: ltr; }
.settings-modal header { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px; border-bottom: 1px solid #303746; }
.settings-modal header div { display: flex; flex-direction: column; gap: 3px; }
.settings-modal header strong { font-size: 14px; }
.settings-modal header small, .hint { color: #8995a8; font-size: 11px; }
.close { font-size: 22px; color: #aab4c4; }
.tabs { display: flex; gap: 4px; padding: 0 14px; border-bottom: 1px solid #303746; }
.tabs button { padding: 11px 12px; color: #929db0; font-size: 12px; border-bottom: 2px solid transparent; }
.tabs button.active { color: #fff; border-bottom-color: #2962ff; }
.tab-content { overflow-y: auto; padding: 12px 16px; }
.tab-content h4 { margin: 8px 0; padding-bottom: 6px; color: #aab6c8; font-size: 10px; text-transform: uppercase; border-bottom: 1px solid #303746; }
.line-input, .line-style { padding: 9px 10px; margin: 9px 0; border: 1px solid #303746; border-radius: 6px; }
.line-input h5 { display: flex; align-items: center; gap: 7px; margin: 0 0 5px; font-size: 12px; font-weight: 600; }
.line-input h5 i { width: 8px; height: 8px; border-radius: 50%; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 34px; color: #c3cada; font-size: 11px; }
.row input[type=number], .row select, .line-style-options select { width: 145px; min-height: 27px; padding: 3px 7px; color: #e2e8f0; background: #10141c; border: 1px solid #394354; border-radius: 4px; font-size: 11px; }
.row input[type=checkbox], .line-style input[type=checkbox], .visibility input { accent-color: #2962ff; }
.hint { line-height: 1.6; }
.line-style-head { display: flex; align-items: center; justify-content: space-between; font-size: 12px; }
.line-style-head label { display: flex; align-items: center; gap: 7px; }
.line-style-head input[type=color] { width: 36px; height: 25px; padding: 2px; background: #10141c; border: 1px solid #394354; border-radius: 4px; }
.line-style-options { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; padding-top: 10px; }
.line-style-options label { display: flex; align-items: center; align-items: center; gap: 5px; color: #c3cada; font-size: 10px; }
.line-style-options select { width: 82px; }
.line-style-options .opacity { flex: 1; min-width: 110px; }
.line-style-options input[type=range] { width: 75px; }
.line-style-options small { color: #8995a8; }
.visibility { display: grid; grid-template-columns: 1fr 1fr; gap: 13px 10px; padding: 8px 0; color: #c3cada; font-size: 12px; }
.visibility label { display: flex; align-items: center; gap: 7px; }
.settings-modal footer { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid #303746; }
.settings-modal footer span { flex: 1; }
.settings-modal footer button { padding: 7px 13px; border-radius: 5px; font-size: 11px; }
.reset, .cancel { color: #c3cada; border: 1px solid #465267; }
.done { color: white; background: #2962ff; }
@media (max-width: 520px) {
  .settings-modal { max-height: 92vh; }
  .line-style-options { gap: 7px; }
  .line-style-options select { width: 68px; }
}
</style>
