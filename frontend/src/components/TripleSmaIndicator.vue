<template>
  <div class="sma-controls" dir="rtl">
    <div class="sma-list">
      <div v-for="item in settings" :key="item.id" class="sma-chip">
        <button class="sma-name" type="button" :class="{ muted: !item.enabled }" :aria-pressed="item.enabled" @click="item.enabled = !item.enabled">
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
    <div v-if="current" class="modal-backdrop indicator-settings-backdrop" @pointerdown.self="cancelSettings" @keydown.esc.stop.prevent="cancelSettings">
      <section class="settings-modal" role="dialog" aria-modal="true" aria-labelledby="sma-modal-title">
        <header>
          <div><strong id="sma-modal-title">تنظیمات Triple SMA</strong><small>Three Simple Moving Averages</small></div>
          <button ref="closeButton" class="close" type="button" aria-label="بستن تنظیمات" @click="cancelSettings">×</button>
        </header>
        <nav class="tabs">
          <button v-for="tab in tabs" :key="tab.id" :class="{ active: activeTab === tab.id }" type="button" @click="activeTab = tab.id">{{ tab.label }}</button>
        </nav>

        <div v-if="activeTab === 'inputs'" class="tab-content">
          <h4>Moving Average Inputs</h4>
          <section v-for="(line, index) in current.inputs.lines" :key="index" class="line-input">
            <h5><i :style="{ background: current.style.lines[index].color }"></i> SMA {{ index + 1 }}</h5>
            <label class="row"><span>Length</span><input v-model.number="line.length" type="number" min="1" max="5000"></label>
            <label class="row"><span>Source</span><select v-model="line.source"><option v-for="source in priceSources" :key="source" :value="source">{{ source.toUpperCase() }}</option></select></label>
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
          <button type="button" class="done" :disabled="!validDraft" @click="applySettings">OK</button>
        </footer>
      </section>
    </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { LineSeries } from 'lightweight-charts'
import type { IChartApi, UTCTimestamp } from 'lightweight-charts'
import { createSma, priceSources, timeframeGroup, validLength } from '../chart/indicators/calculations'
import type { IndicatorFeed, PriceSource, VisibilityKey } from '../chart/indicators/calculations'
import { IndicatorPlot, lineStyle, withOpacity } from '../chart/indicators/plots'
import { autosaveChartSettings, databaseSetting } from '../services/chart-settings.service'
import { useChartContextStore } from '../stores/chart_context_store'

interface LineInput { length: number; source: PriceSource }
interface LineStyleSettings { visible: boolean; color: string; width: 1 | 2 | 3 | 4; lineStyle: string; opacity: number }
interface Settings {
  id: string
  enabled: boolean
  inputs: { lines: LineInput[] }
  style: { lines: LineStyleSettings[]; showScaleLabels: boolean; showStatusLine: boolean; precision: number }
  visibility: Record<VisibilityKey, boolean>
}
type SmaPlot = { plot: IndicatorPlot; calculate: ReturnType<typeof createSma>; length: number; source: PriceSource }

const props = defineProps<{ feed: IndicatorFeed }>()
const context = useChartContextStore()
const tabs = [{ id: 'inputs', label: 'Inputs' }, { id: 'style', label: 'Style' }, { id: 'visibility', label: 'Visibility' }] as const
const visibilityOptions: Array<{ key: VisibilityKey; label: string }> = [
  { key: 'seconds', label: 'Seconds' }, { key: 'minutes', label: 'Minutes' }, { key: 'hours', label: 'Hours' },
  { key: 'days', label: 'Days' }, { key: 'weeks', label: 'Weeks' }, { key: 'months', label: 'Months' },
  { key: 'ranges', label: 'Ranges' },
]
const colors = ['#ff9800', '#089981', '#9c27b0']

function defaults(id: string): Settings {
  return {
    id, enabled: true,
    inputs: { lines: [20, 50, 200].map(length => ({ length, source: 'close' })) },
    style: {
      lines: colors.map(color => ({ visible: true, color, width: 2, lineStyle: 'solid', opacity: 100 })),
      showScaleLabels: true,
      showStatusLine: true,
      precision: 2,
    },
    visibility: { seconds: true, minutes: true, hours: true, days: true, weeks: true, months: true, ranges: true },
  }
}

function loadSettings(): Settings[] {
  const stored = databaseSetting<{ items: Settings[] }>('indicators:triple-sma')?.items
  if (!Array.isArray(stored)) return []
  return stored.map(item => {
    const base = defaults(item.id || crypto.randomUUID())
    return {
      ...base, ...item,
      inputs: {
        lines: base.inputs.lines.map((line, index) => {
          const saved = item.inputs?.lines?.[index]
          return saved && validLength(saved.length) && priceSources.includes(saved.source) ? saved : line
        }),
      },
      style: {
        ...base.style, ...item.style,
        lines: base.style.lines.map((line, index) => ({ ...line, ...item.style?.lines?.[index] })),
      },
      visibility: { ...base.visibility, ...item.visibility },
    }
  })
}

const settings = ref(loadSettings())
const current = ref<Settings | null>(null)
const closeButton = ref<HTMLButtonElement | null>(null)
const activeTab = ref<typeof tabs[number]['id']>('inputs')
const validDraft = computed(() => current.value?.inputs.lines.every(input => validLength(input.length)))
const instances = new Map<string, SmaPlot[]>()
let currentChart: IChartApi | null = null

function configure(chart: IChartApi) {
  const group = timeframeGroup(props.feed.timeframe)
  const visible = settings.value.filter(item => item.enabled && item.visibility[group])
  for (const id of instances.keys()) {
    if (!visible.some(item => item.id === id)) removeSeries(id)
  }
  for (const item of visible) {
    let plots = instances.get(item.id)
    if (!plots) {
      plots = item.inputs.lines.map(input => ({
        length: input.length, source: input.source, calculate: createSma(input.length, input.source),
        plot: new IndicatorPlot(chart.addSeries(LineSeries, { priceLineVisible: false })),
      }))
      instances.set(item.id, plots)
    }
    plots.forEach((line, index) => {
      const input = item.inputs.lines[index]
      const style = item.style.lines[index]
      if (line.length !== input.length || line.source !== input.source) {
        line.length = input.length
        line.source = input.source
        line.calculate = createSma(input.length, input.source)
      }
      line.plot.series.applyOptions({
        color: withOpacity(style.color, style.opacity),
        lineWidth: style.width,
        lineStyle: lineStyle(style.lineStyle),
        visible: style.visible,
        lastValueVisible: item.style.showScaleLabels,
        title: item.style.showStatusLine ? 'SMA ' + input.length : '',
        priceFormat: { type: 'price', precision: item.style.precision, minMove: 10 ** -item.style.precision },
      })
    })
  }
}

function updateData() {
  const { candles, count = candles.length } = props.feed
  for (const lines of instances.values()) {
    for (const line of lines) {
      if (!line.plot.series.options().visible) continue
      const start = line.calculate.sync(candles, count)
      line.plot.sync(count, start, index => {
        const value = line.calculate.values[index]
        const time = candles[index].time as UTCTimestamp
        return value === null ? { time } : { time, value }
      })
    }
  }
}

function removeSeries(id: string) {
  for (const { plot } of instances.get(id) ?? []) {
    try { currentChart?.removeSeries(plot.series) } catch { /* The chart can be disposed first. */ }
  }
  instances.delete(id)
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
function applySettings() {
  const draft = current.value
  if (!draft || !validDraft.value) return
  const index = settings.value.findIndex(item => item.id === draft.id)
  if (index >= 0) settings.value[index] = draft
  current.value = null
}
function resetCurrent() {
  if (current.value) current.value = { ...defaults(current.value.id), enabled: current.value.enabled }
}
function cancelSettings() {
  current.value = null
}
function removeIndicator(id: string) {
  const index = settings.value.findIndex(item => item.id === id)
  if (index >= 0) settings.value.splice(index, 1)
  if (current.value?.id === id) cancelSettings()
}

watch([() => context.chart as IChartApi | null, () => props.feed.timeframe, () => JSON.stringify(settings.value)],
  ([chart]) => {
    if (chart !== currentChart) {
      for (const id of instances.keys()) removeSeries(id)
      currentChart = chart
    }
    if (chart) configure(chart)
    updateData()
  }, { immediate: true, flush: 'post' })
watch(() => props.feed, updateData, { flush: 'post' })
watch(() => JSON.stringify(settings.value), () => {
  autosaveChartSettings('indicators:triple-sma', { items: settings.value })
}, { flush: 'post' })
onBeforeUnmount(() => {
  for (const id of instances.keys()) removeSeries(id)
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
