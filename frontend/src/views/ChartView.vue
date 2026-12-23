<template>
  <section class="chart-view" aria-label="فضای نمودار">
    <div class="chart-wrapper">
      <header class="chart-head" :style="{ color: appearance.textColor }">
        <div class="legend-top">
          <div class="instrument-line">
            <button type="button" class="instrument-name" title="تغییر نماد" @click="openSearch">
              <AssetIcon :ticker="base" /><h1>{{ assetInfo(base).name }} / {{ assetInfo(quote).name }}</h1>
            </button>
            <i>·</i><b>{{ interval }}</b><i>·</i><b>{{ exchange }}</b>
            <span v-if="replaying" class="replay-label">بازپخش</span>
            <span v-else class="status-dot" :class="{ live: market.live && isDisplayedMarket }" :title="market.live && isDisplayedMarket ? 'متصل به بازار' : 'بدون اتصال زنده'"></span>
          </div>
          <div class="legend numbers" :style="{ color: candle && candle.close < candle.open ? appearance.downColor : appearance.upColor }">
            <span v-for="field in priceFields" :key="field.key" :title="field.title">
              <small>{{ field.label }}</small>{{ formatPrice(candle?.[field.key]) }}
            </span>
            <span class="bar-change">{{ formatChange(changeSince(candle?.open, candle?.close)) }}</span>
          </div>
        </div>
        <div v-if="candle?.reported_range" class="reported-range numbers">
          <bdi>دامنهٔ گزارش‌شدهٔ LBank</bdi>
          <bdi>H {{ formatPrice(candle.reported_range.high) }}</bdi>
          <bdi>L {{ formatPrice(candle.reported_range.low) }}</bdi>
        </div>
        <div v-if="volume && displayCandles.length" class="volume-key numbers">
          Vol · {{ base }} <b :style="{ color: candle && candle.close < candle.open ? appearance.downColor : appearance.upColor }">{{ formatVolume(candle?.volume) }}</b>
        </div>
      </header>
      <span class="unit" :style="{ background: appearance.backgroundColor, color: appearance.textColor }">{{ quote }}</span>

      <TradingViewChart ref="chartRef" :market-key="replaying ? displayMarketKey + ':replay' : displayMarketKey" :candles="plottedCandles"
                        :candle-revision="replaying ? 0 : market.candleRevision"
                        :live-price="!replaying && isDisplayedMarket ? market.livePrice?.price ?? null : null"
                        :history-loading="market.historyLoading" :history-exhausted="market.historyExhausted"
                        :timeframe="interval" :countdown-enabled="!replaying && isDisplayedMarket"
                        :volume="volume" :chart-style="chartStyle" :free-pan="freePan" :appearance="appearance"
                        @inspect="hoverTime = $event" @near-history-start="loadOlderCandles"
                        @region-zoom="freePan = true"/>
      <LiquidationHeatmapOverlay ref="heatmapRef" v-if="heatmap && !replaying" :coin="base" :timeframe="interval" />
      <div v-if="displayCandles.length && !market.error && !market.loading" class="chart-navigation" aria-label="پیمایش نمودار">
        <button class="icon-btn" type="button" title="کوچک‌نمایی" aria-label="کوچک‌نمایی" @click="chartRef?.zoom(1.33)"><UiIcon name="minus" :size="17" /></button>
        <button class="icon-btn" type="button" title="بزرگ‌نمایی" aria-label="بزرگ‌نمایی" @click="chartRef?.zoom(0.75)"><UiIcon name="plus" :size="17" /></button>
        <button class="icon-btn" type="button" title="نمایش همه کندل‌ها" aria-label="نمایش همه کندل‌ها" @click="resetChart"><UiIcon name="fit" :size="17" /></button>
        <button class="icon-btn" type="button" title="رفتن به آخرین کندل" aria-label="رفتن به آخرین کندل" @click="goToLatest"><UiIcon name="latest" :size="17" /></button>
      </div>
      <div v-if="market.loading || market.error || !displayCandles.length" class="state-layer">
        <div class="chart-state" dir="rtl" :role="market.error ? 'alert' : 'status'">
          <span v-if="market.loading" class="spinner"></span>
          <UiIcon v-else :name="market.error ? 'chart' : 'candles'" :size="23"/>
          <strong>{{
              market.loading ? 'در حال دریافت کندل‌ها' : market.error ? 'دریافت داده‌های بازار ناموفق بود' : 'داده‌ای برای این نماد موجود نیست'
            }}</strong>
          <span class="state-source"><bdi>{{ market.symbol }}</bdi> · <bdi>{{ market.timeframe }}</bdi> · LBank</span>
          <button v-if="market.error" class="retry" type="button" :title="market.error" @click="retryLoad">
            <UiIcon name="retry" :size="14"/>
            تلاش مجدد
          </button>
        </div>
      </div>
      <div
          v-if="market.historyLoading || market.historyError || (market.connectionError && !market.loading && !market.error)"
          class="chart-notice" role="status" dir="auto">
        {{ market.historyLoading ? 'در حال دریافت تاریخچه…' : market.historyError || market.connectionError }}
      </div>
    </div>
    <section v-if="replayBars" class="replay-bar" aria-label="کنترل بازپخش">
      <UiIcon name="replay" :size="18" />
      <button type="button" class="icon-btn" :aria-label="playing ? 'مکث' : 'پخش'" :title="playing ? 'مکث' : 'پخش'" :disabled="replayCount === replayBars.length" @click="togglePlayback">
        <UiIcon :name="playing ? 'pause' : 'play'" :size="16" />
      </button>
      <button type="button" class="icon-btn" title="کندل بعدی" aria-label="کندل بعدی" :disabled="replayCount === replayBars.length" @click="advanceReplay"><UiIcon name="next" :size="15" /></button>
      <input type="range" v-model.number="replayCount" min="1" :max="replayBars.length" aria-label="موقعیت بازپخش" @input="pauseReplay" />
      <time>{{ new Date(replayBars[replayCount - 1].time * 1000).toISOString().slice(0, 16).replace('T', ' ') }} UTC</time>
      <button type="button" class="icon-btn" aria-label="پایان بازپخش" title="بازگشت به نمودار زنده" @click="stopReplay"><UiIcon name="close" :size="16" /></button>
    </section>
    <footer class="chart-foot">
      <div class="range-actions" aria-label="محدوده نمایش نمودار">
        <button v-for="range in ranges" :key="range.label" type="button" :title="range.title" :disabled="market.loading || !candle" @click="selectRange(range)">{{ range.label }}</button>
        <label class="range-picker" title="انتخاب محدوده زمانی"><UiIcon name="calendar" :size="17" /><span>بازه</span><UiIcon name="down" :size="11" />
          <select aria-label="محدوده نمایش نمودار" :disabled="market.loading || !candle" @change="pickRange"><option value="">انتخاب بازه</option><option v-for="range in ranges" :key="range.label" :value="range.label">{{ range.title }}</option></select>
        </label>
      </div>
      <div class="foot-info">
        <time>{{ clock }} <span>UTC</span></time><i></i>
        <button type="button" class="scale" title="مقیاس درصدی" aria-label="مقیاس درصدی" :aria-pressed="appearance.priceScaleMode === 'percentage'" @click="toggleScale('percentage')">%</button>
        <button type="button" class="scale" title="مقیاس لگاریتمی" aria-label="مقیاس لگاریتمی" :aria-pressed="appearance.priceScaleMode === 'logarithmic'" @click="toggleScale('logarithmic')">log</button>
        <button type="button" class="scale" title="مقیاس خودکار قیمت" aria-label="مقیاس خودکار قیمت" :aria-pressed="!freePan" @click="freePan = !freePan">auto</button>
      </div>
    </footer>
  </section>
</template>

<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch,} from 'vue'
import AssetIcon from '../components/AssetIcon.vue'
import UiIcon from '../components/UiIcon.vue'
import {assetInfo, changeSince, formatChange, formatPrice, formatVolume} from '../market_display'
import TradingViewChart from '../components/TradingViewChart.vue'
import LiquidationHeatmapOverlay from '../components/LiquidationHeatmapOverlay.vue'
import type { ChartAppearanceSettings, ChartStyle } from '../types/chart-settings'
import {useMarketStore} from '../stores/market_store'
import type {Candle} from '../types'
import type { IndicatorFeed } from '../chart/indicators/calculations'

defineProps<{ volume: boolean, chartStyle: ChartStyle, heatmap: boolean }>()
const appearance = defineModel<ChartAppearanceSettings>('appearance', { required: true })
const market = useMarketStore()
const freePan = ref(false)
const heatmapRef = ref<InstanceType<typeof LiquidationHeatmapOverlay> | null>(null)
const hoverTime = ref<number | null>(null)
const clock = ref(new Date().toISOString().slice(11, 19))
let clockTimer: number | undefined
const priceFields = [
  {key: 'open', label: 'O', title: 'قیمت باز شدن'}, {key: 'high', label: 'H', title: 'بیشترین قیمت'},
  {key: 'low', label: 'L', title: 'کمترین قیمت'}, {key: 'close', label: 'C', title: 'قیمت بسته شدن'},
] as const

function openSearch() {
  window.dispatchEvent(new Event('trade:open-symbol-search'))
}

const chartRef = ref<
    InstanceType<typeof TradingViewChart> | null
>(null)

// Candle data currently displayed on the chart.
// This is intentionally separate from market.candles so the previous
// market stays visible while the next request is loading.
const displayCandles = shallowRef<Candle[]>([])

// Identifies the market whose candle data is currently displayed.
// It changes only after successful loading of the next market.
const displayMarketKey = ref('')
const replayBars = shallowRef<Candle[] | null>(null)
const replayCount = ref(0)
const playing = ref(false)
let playbackTimer: number | undefined
const replaying = computed(() => replayBars.value !== null)
const plottedCandles = computed(() => replayBars.value ? replayBars.value.slice(0, replayCount.value) : displayCandles.value)
const identity = computed(() => (displayMarketKey.value || currentMarketKey()).split(':'))
const exchange = computed(() => identity.value[0] === 'lbank' ? 'LBank' : identity.value[0])
const base = computed(() => identity.value[1].split('/')[0])
const quote = computed(() => identity.value[1].split('/')[1] ?? '')
const interval = computed(() => identity.value[2])
const isDisplayedMarket = computed(() => displayMarketKey.value === currentMarketKey())
const indicatorFeed = computed<IndicatorFeed>(() => ({
  candles: replayBars.value ?? displayCandles.value,
  count: replayBars.value ? replayCount.value : undefined,
  marketKey: displayMarketKey.value,
  timeframe: interval.value,
  revision: !replaying.value && isDisplayedMarket.value ? market.candleRevision : 0,
  replaying: replaying.value,
}))
const canReplay = computed(() => isDisplayedMarket.value && !market.loading && !market.error && displayCandles.value.length > 1)
const candle = computed(() => {
  // WebSocket updates can mutate the final candle in place.
  if (!replaying.value) void market.candleRevision
  const bars = plottedCandles.value
  if (hoverTime.value !== null) {
    let low = 0
    let high = bars.length - 1
    while (low <= high) {
      const middle = (low + high) >>> 1
      const time = bars[middle].time
      if (time === hoverTime.value) return bars[middle]
      if (time < hoverTime.value) low = middle + 1
      else high = middle - 1
    }
  }
  return bars[bars.length - 1]
})

let isUnmounted = false
let loadSequence = 0
let isSwitchingMarket = false

function currentMarketKey(): string {
  return [
    market.exchange,
    market.symbol,
    market.timeframe,
  ].join(':')
}

function isRequestOutdated(
    sequence: number,
    requestedKey: string,
): boolean {
  return (
      isUnmounted ||
      sequence !== loadSequence ||
      requestedKey !== currentMarketKey()
  )
}

/**
 * Load the selected symbol/timeframe.
 *
 * Only the latest request may replace the displayed candles
 * or start a WebSocket connection.
 */
async function loadCurrentMarket(): Promise<void> {
  const sequence = ++loadSequence
  const requestedKey = currentMarketKey()

  stopReplay()
  if (pendingRange?.key !== requestedKey) pendingRange = null
  isSwitchingMarket = true
  hoverTime.value = null

  // Stop the previous market connection immediately.
  market.stopLive()

  try {
    await market.load()

    if (isRequestOutdated(sequence, requestedKey)) {
      return
    }

    // On API error, retain the previous chart.
    // The error banner informs the user about the failed switch.
    if (market.error) {
      return
    }

    // Commit the new market only after successful API completion.
    displayCandles.value = market.candles
    displayMarketKey.value = requestedKey

    await nextTick()

    if (isRequestOutdated(sequence, requestedKey)) {
      return
    }

    // The chart resets its logical range when marketKey changes.
    // This call ensures the newest candle is visible after the update.
    if (displayCandles.value.length > 0) {
      if (pendingRange?.key === requestedKey) applyRange(pendingRange.range)
      else chartRef.value?.scrollToLatest()
    }

    // Start only the latest selected market's live connection.
    market.startLive()
  } finally {
    if (sequence === loadSequence) {
      isSwitchingMarket = false
    }
  }
}

/**
 * Keep the display synchronized with history pagination
 * and WebSocket candle-array replacements.
 *
 * During a market switch, only loadCurrentMarket is allowed
 * to commit the new symbol's candles.
 */
watch(
    () => market.candles,
    candles => {
      if (
          isSwitchingMarket ||
          market.loading ||
          market.error
      ) {
        return
      }

      displayCandles.value = candles
    },
    {flush: 'post'},
)

/**
 * One watcher handles both symbol and timeframe changes.
 */
watch(
    () => [
      market.exchange,
      market.symbol,
      market.timeframe,
    ],
    () => {
      void loadCurrentMarket()
    },
    {flush: 'post'},
)

async function initialize(): Promise<void> {
  // Symbol loading should not block initial candle loading.
  void market.loadSymbols()

  await loadCurrentMarket()
}

function loadOlderCandles(): void {
  if (
      replaying.value ||
      market.loading ||
      market.historyLoading ||
      market.historyExhausted ||
      isSwitchingMarket
  ) {
    return
  }

  void market.loadOlder()
}

const ranges = [
  { label: '1D', title: 'یک روز', frame: '5m', days: 1 },
  { label: '5D', title: 'پنج روز', frame: '30m', days: 5 },
  { label: '1M', title: 'یک ماه', frame: '1h', months: 1 },
  { label: '3M', title: 'سه ماه', frame: '4h', months: 3 },
  { label: '6M', title: 'شش ماه', frame: '1d', months: 6 },
  { label: 'YTD', title: 'از ابتدای سال میلادی', frame: '1d' },
  { label: '1Y', title: 'یک سال', frame: '1d', months: 12 },
  { label: '5Y', title: 'پنج سال', frame: '1w', months: 60 },
  { label: 'All', title: 'تمام تاریخچه موجود', frame: '1M' },
] as const
type DateRange = typeof ranges[number]
let pendingRange: { key: string, range: DateRange } | null = null

function applyRange(range: DateRange) {
  pendingRange = null
  const last = displayCandles.value[displayCandles.value.length - 1]
  if (!last) return
  if (range.label === 'All') return resetChart()
  const start = new Date(last.time * 1000)
  if ('days' in range) start.setUTCDate(start.getUTCDate() - range.days)
  else if ('months' in range) {
    const day = start.getUTCDate()
    start.setUTCDate(1)
    start.setUTCMonth(start.getUTCMonth() - range.months + 1, 0)
    start.setUTCDate(Math.min(day, start.getUTCDate()))
  } else start.setTime(Date.UTC(start.getUTCFullYear(), 0, 1))
  chartRef.value?.showPeriod(start.getTime() / 1000, last.time)
}

async function selectRange(range: DateRange) {
  if (replaying.value) {
    stopReplay()
    await nextTick()
  }
  const sameFrame = market.timeframe === range.frame
  if (sameFrame && isDisplayedMarket.value && !market.error) return applyRange(range)
  market.timeframe = range.frame
  pendingRange = { key: currentMarketKey(), range }
  if (sameFrame) await loadCurrentMarket()
}

function pickRange(event: Event) {
  const select = event.target as HTMLSelectElement
  const range = ranges.find(item => item.label === select.value)
  select.value = ''
  if (range) selectRange(range)
}

function toggleScale(mode: 'percentage' | 'logarithmic') {
  appearance.value = { ...appearance.value, priceScaleMode: appearance.value.priceScaleMode === mode ? 'normal' : mode }
}

function pauseReplay() {
  window.clearInterval(playbackTimer)
  playing.value = false
}

function stopReplay() {
  pauseReplay()
  replayBars.value = null
}

function toggleReplay() {
  if (replaying.value) return stopReplay()
  if (!canReplay.value) return
  const bars = displayCandles.value.slice()
  replayCount.value = Math.max(1, bars.length - 50)
  hoverTime.value = null
  replayBars.value = bars
}

function advanceReplay() {
  if (!replayBars.value) return
  replayCount.value = Math.min(replayCount.value + 1, replayBars.value.length)
  if (replayCount.value === replayBars.value.length) pauseReplay()
}

function togglePlayback() {
  if (playing.value) return pauseReplay()
  advanceReplay()
  if (!replayBars.value || replayCount.value === replayBars.value.length) return
  playing.value = true
  playbackTimer = window.setInterval(advanceReplay, 700)
}

watch(replayCount, async () => {
  await nextTick()
  if (replaying.value) chartRef.value?.followReplay()
})

function downloadSnapshot() {
  chartRef.value?.downloadSnapshot(base.value + quote.value + '-' + interval.value + '-' + exchange.value, heatmapRef.value?.canvas)
}

function resetChart(): void {
  chartRef.value?.resetView()
}

function goToLatest(): void {
  chartRef.value?.scrollToLatest()
}

function retryLoad(): void {
  void loadCurrentMarket()
}

const DRAWING_SHORTCUTS: Record<string, string> = {
  l: 'line',
  t: 'trend_line',
  h: 'horizontal_line',
  v: 'vertical_line',
  r: 'rectangle',
  b: 'brush',
  f: 'fib_retracement',
}

function onChartKeydown(event: KeyboardEvent): void {
  const target = event.target
  if (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))
  ) return

  if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') || target instanceof Element && target.closest('[inert]')) return
  if (event.altKey || (event.ctrlKey && event.key !== '0') || event.metaKey) return

  const key = event.key.toLowerCase()

  if (event.key === 'Escape') {
    window.dispatchEvent(new CustomEvent('trade:drawing-tool-select', {
      detail: { toolId: null },
    }))
    return
  }

  if (event.ctrlKey && event.key === '0') {
    event.preventDefault()
    resetChart()
    return
  }

  if (event.key === 'Home') {
    event.preventDefault()
    goToLatest()
    return
  }

  if (key === '+' || key === '=') {
    event.preventDefault()
    chartRef.value?.zoom(0.75)
    return
  }

  if (key === '-' || key === '_') {
    event.preventDefault()
    chartRef.value?.zoom(1.33)
    return
  }

  if (key === 'a') {
    freePan.value = !freePan.value
    return
  }

  const toolId = DRAWING_SHORTCUTS[key]
  if (toolId) {
    event.preventDefault()
    window.dispatchEvent(new CustomEvent('trade:drawing-tool-select', {
      detail: { toolId },
    }))
  }
}

defineExpose({
  candle, identity, downloadSnapshot, indicatorFeed, canReplay, replaying, toggleReplay,
  resetChart,
  goToLatest,
})

onMounted(() => {
  window.addEventListener('keydown', onChartKeydown)
  clockTimer = window.setInterval(() => {
    clock.value = new Date().toISOString().slice(11, 19)
  }, 1000)
  isUnmounted = false
  void initialize()
})

onBeforeUnmount(() => {
  pauseReplay()
  window.removeEventListener('keydown', onChartKeydown)
  window.clearInterval(clockTimer)
  isUnmounted = true

  // Invalidate all pending requests.
  loadSequence += 1

  // Stop the active market connection.
  market.stopLive()
})
</script>

<style scoped>
.chart-view { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--tv-bg-primary); border-radius: 3px; container-type: inline-size; }
.chart-wrapper { position: relative; flex: 1; min-height: 0; overflow: hidden; }
.chart-head { position: absolute; z-index: 3; inset: 7px 72px auto 11px; pointer-events: none; }
.legend-top, .instrument-line, .instrument-name, .legend, .volume-key { display: flex; align-items: center; }
.legend-top { flex-wrap: wrap; column-gap: 12px; row-gap: 2px; }
.instrument-line { gap: 6px; min-width: 0; }
.instrument-line i { font-style: normal; opacity: .75; }
.instrument-line b, h1 { font-size: 15px; font-weight: 500; white-space: nowrap; }
.instrument-name { color: inherit; pointer-events: auto; padding: 1px 2px; margin-left: -2px; gap: 7px; min-width: 0; border-radius: 3px; }
.instrument-name:hover { background: var(--tv-bg-hover); }
h1 { margin: 0; overflow: hidden; text-overflow: ellipsis; }
.instrument-name .asset-icon { font-size: 13px; }
.status-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #787b86; margin-left: 3px; }
.status-dot.live { background: var(--tv-up-color); box-shadow: 0 0 0 3px #26a69a20; }
.legend { gap: 7px; white-space: nowrap; font-size: 12px; }
.legend span { display: inline-flex; gap: 2px; align-items: baseline; }
.legend small { font-size: 11px; color: var(--tv-text-secondary); }
.reported-range { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 3px; font-size: 11px; }
.volume-key { gap: 7px; margin-top: 4px; font-size: 12px; }
.volume-key b { font-weight: 500; }
.unit { position: absolute; top: 6px; right: 5px; z-index: 2; padding: 0 6px; border: 1px solid var(--tv-border-color); border-radius: 3px; font-size: 10px; font-weight: 600; pointer-events: none; }
.chart-navigation { position: absolute; z-index: 4; bottom: 36px; left: calc(50% - 32px); transform: translateX(-50%); display: flex; gap: 3px; opacity: 0; pointer-events: none; transition: opacity .14s; }
.chart-wrapper:hover .chart-navigation, .chart-navigation:focus-within { opacity: 1; pointer-events: auto; }
.chart-navigation button { width: 30px; height: 28px; background: var(--tv-surface); border: 1px solid var(--tv-border-color); color: var(--tv-text-primary); }
.chart-navigation button:hover { background: var(--tv-bg-hover); }
.state-layer { position: absolute; inset: 0; z-index: 8; display: grid; place-items: center; padding: 12px; pointer-events: none; }
.chart-state { display: grid; justify-items: center; gap: 7px; padding: 14px 18px; background: var(--tv-surface); border: 1px solid var(--tv-hairline); border-radius: 8px; color: var(--tv-text-secondary); text-align: center; }
.chart-state strong { color: var(--tv-text-primary); font-size: 13px; } .state-source { font-size: 11px; }
.retry { display: flex; align-items: center; gap: 5px; padding: 5px 9px; border-radius: 4px; color: var(--tv-accent); pointer-events: auto; }
.retry:hover { background: var(--tv-selected); }
.spinner { width: 18px; height: 18px; border: 2px solid var(--tv-border-color); border-top-color: var(--tv-accent); border-radius: 50%; animation: spin .75s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.chart-notice { position: absolute; z-index: 6; left: 12px; bottom: 38px; max-width: 80%; background: var(--tv-surface); border: 1px solid var(--tv-border-color); border-radius: 4px; padding: 3px 8px; font-size: 11px; }
.replay-label { color: var(--tv-accent); font-size: 10px; }
.replay-bar { flex: none; display: flex; gap: 5px; align-items: center; padding: 2px 9px; border-top: 1px solid var(--tv-border-color); background: var(--tv-surface); }
.replay-bar > svg { color: var(--tv-accent); } .replay-bar button { width: 27px; height: 28px; } .replay-bar button:disabled { opacity: .4; }
.replay-bar input { min-width: 40px; flex: 1; accent-color: var(--tv-accent); }
.replay-bar time { white-space: nowrap; font-size: 10px; color: var(--tv-text-secondary); }
.chart-foot, .foot-info, .range-actions, .range-picker { display: flex; align-items: center; }
.chart-foot { flex: none; height: 36px; border-top: 1px solid var(--tv-hairline); justify-content: space-between; padding: 0 8px; gap: 6px; }
.chart-foot button, .range-picker { border-radius: 4px; padding: 3px 6px; color: var(--tv-text-primary); font-size: 12px; }
.chart-foot button:hover, .range-picker:hover { background: var(--tv-bg-hover); }
.chart-foot button:disabled { opacity: .48; }
.range-picker { display: none; position: relative; gap: 5px; }
.range-picker select { cursor: pointer; position: absolute; inset: 0; width: 100%; opacity: 0; }
.range-picker:focus-within { outline: 1px solid var(--tv-accent); }
.chart-foot button[aria-pressed=true] { color: var(--tv-accent); }
.foot-info time { white-space: nowrap; font-size: 12px; font-variant-numeric: tabular-nums; }
.foot-info i { width: 1px; height: 16px; margin: 0 5px; background: var(--tv-border-color); }
@container (max-width: 585px) {
  .range-actions button { display: none; } .range-picker { display: flex; }
  .legend-top { flex-direction: column; align-items: flex-start; }
  .chart-head { inset-inline: 8px 60px; } .legend { font-size: 11px; gap: 5px; flex-wrap: wrap; }
  .bar-change { display: none !important; } h1, .instrument-line b { font-size: 13px; }
}
@media (hover: none) { .chart-navigation { opacity: 1; pointer-events: auto; bottom: 30px; } }
</style>
