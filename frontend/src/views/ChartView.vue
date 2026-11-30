<template>
  <section class="chart-view" aria-label="فضای نمودار">
    <header class="chart-head">
      <div class="instrument-line">
        <button type="button" class="instrument-name" title="تغییر نماد" @click="openSearch">
          <AssetIcon :ticker="base"/>
          <h1>{{ assetInfo(base).name }} / {{ assetInfo(quote).name }}</h1>
        </button>
        <i>·</i><b>{{ interval }}</b><i>·</i><b class="exchange">{{ exchange }}</b>
        <div class="unit" :title="'واحد قیمت: ' + quote">{{ quote }}</div>
      </div>
      <ChartAppearanceSettings v-model="appearanceSettings" />
      <div class="legend numbers" :class="candle && (candle.close >= candle.open ? 'positive' : 'negative')">
        <span v-for="field in priceFields" :key="field.key" :title="field.title">
          <small>{{ field.label }}</small>{{ formatPrice(candle?.[field.key]) }}
        </span>
        <span class="bar-change">{{ formatChange(changeSince(candle?.open, candle?.close)) }}</span>
      </div>
      <RsiIndicator :candles="displayCandles" :revision="market.candleRevision" :timeframe="interval" />
      <TripleSmaIndicator :candles="displayCandles" :revision="market.candleRevision" :timeframe="interval" />
    </header>
    <div class="chart-wrapper">

      <TradingViewChart ref="chartRef" :market-key="displayMarketKey" :candles="displayCandles"
                        :candle-revision="market.candleRevision"
                        :live-price="isDisplayedMarket ? market.livePrice?.price ?? null : null"
                        :history-loading="market.historyLoading" :history-exhausted="market.historyExhausted"
                        :grid="grid" :volume="volume" :hollow="hollow" :free-pan="freePan" :appearance="appearanceSettings"
                        @inspect="hoverTime = $event" @near-history-start="loadOlderCandles"/>
      <LiquidationHeatmapOverlay v-if="liquidationHeatmapEnabled" :coin="base" :timeframe="interval"/>
      <div v-if="volume && displayCandles.length" class="volume-key numbers">
        <UiIcon name="volume" :size="13"/>
        Vol <span>{{ base }}</span>
        <b :class="candle && (candle.close >= candle.open ? 'positive' : 'negative')">{{
            formatVolume(candle?.volume)
          }}</b>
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
    <footer class="chart-foot">
      <div class="foot-actions">
        <button type="button" class="icon-btn" title="بزرگ‌نمایی" aria-label="بزرگ‌نمایی" @click="chartRef?.zoom(0.75)">
          <UiIcon name="plus" :size="16"/>
        </button>
        <button type="button" class="icon-btn" title="کوچک‌نمایی" aria-label="کوچک‌نمایی" @click="chartRef?.zoom(1.33)">
          <UiIcon name="minus" :size="16"/>
        </button>
        <i></i>
        <button type="button" title="نمایش همه کندل‌ها" aria-label="نمایش همه کندل‌ها" @click="resetChart">
          <UiIcon name="fit" :size="16"/>
          <span>نمای کامل</span></button>
        <button type="button" title="رفتن به آخرین کندل" aria-label="رفتن به آخرین کندل" @click="goToLatest">
          <UiIcon name="latest" :size="16"/>
          <span>آخرین کندل</span></button>
      </div>
      <div class="foot-info">
        <button class="scale" :class="{ auto: liquidationHeatmapEnabled }" type="button" :aria-pressed="liquidationHeatmapEnabled" title="نمایش نقشه لیکوییدیشن" @click="liquidationHeatmapEnabled = !liquidationHeatmapEnabled">Liquidations</button>
        <time>{{ clock }} <span>UTC</span></time>
        <i></i>
        <button class="scale" :class="{ auto: !freePan }" type="button" :aria-pressed="!freePan"
                title="مقیاس خودکار قیمت" @click="freePan = !freePan">{{ freePan ? 'Free' : 'Auto' }}
        </button>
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
import RsiIndicator from '../components/RsiIndicator.vue'
import TripleSmaIndicator from '../components/TripleSmaIndicator.vue'
import ChartAppearanceSettings from '../components/ChartAppearanceSettings.vue'
import { DEFAULT_CHART_APPEARANCE, type ChartAppearanceSettings as ChartAppearance } from '../types/chart-settings'
import { getCachedChartSettings, saveChartSettings, syncChartSettings } from '../services/chart-settings.service'
import {useMarketStore} from '../stores/market_store'
import type {Candle} from '../types'

defineProps<{ grid: boolean, volume: boolean, hollow: boolean }>()
const market = useMarketStore()
const freePan = ref(false)
const appearanceSettings = ref<ChartAppearance>({
  ...DEFAULT_CHART_APPEARANCE,
  ...(getCachedChartSettings<Partial<ChartAppearance>>('chart:appearance') ?? {}),
})
const liquidationHeatmapEnabled = ref(false)
const hoverTime = ref<number | null>(null)
const clock = ref(new Date().toISOString().slice(11, 19))
let clockTimer: number | undefined
const priceFields = [
  {key: 'open', label: 'O', title: 'قیمت باز شدن'}, {key: 'high', label: 'H', title: 'بیشترین قیمت'},
  {key: 'low', label: 'L', title: 'کمترین قیمت'}, {key: 'close', label: 'C', title: 'قیمت بسته شدن'},
] as const

watch(appearanceSettings, settings => {
  void saveChartSettings('chart:appearance', { ...settings })
    .catch(error => console.warn('[settings] chart appearance sync queued for retry', error))
}, { deep: true })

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
const identity = computed(() => (displayMarketKey.value || currentMarketKey()).split(':'))
const exchange = computed(() => identity.value[0] === 'lbank' ? 'LBank' : identity.value[0])
const base = computed(() => identity.value[1].split('/')[0])
const quote = computed(() => identity.value[1].split('/')[1] ?? '')
const interval = computed(() => identity.value[2])
const isDisplayedMarket = computed(() => displayMarketKey.value === currentMarketKey())
const candle = computed(() => {
  // WebSocket updates can mutate the final candle in place.
  void market.candleRevision
  const bars = displayCandles.value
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
      chartRef.value?.scrollToLatest()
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
      market.loading ||
      market.historyLoading ||
      market.historyExhausted ||
      isSwitchingMarket
  ) {
    return
  }

  void market.loadOlder()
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
  resetChart,
  goToLatest,
})

onMounted(() => {
  void syncChartSettings((settingKey, document) => {
    if (settingKey !== 'chart:appearance' || !document.settings || typeof document.settings !== 'object') return
    appearanceSettings.value = {
      ...DEFAULT_CHART_APPEARANCE,
      ...(document.settings as Partial<ChartAppearance>),
    }
  }).then(() => {
    if (!getCachedChartSettings<ChartAppearance>('chart:appearance')) {
      return saveChartSettings('chart:appearance', appearanceSettings.value)
    }
  }).catch(error => console.warn('[settings] chart appearance remote settings unavailable', error))
  window.addEventListener('keydown', onChartKeydown)
  clockTimer = window.setInterval(() => {
    clock.value = new Date().toISOString().slice(11, 19)
  }, 1000)
  isUnmounted = false
  void initialize()
})

onBeforeUnmount(() => {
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
.chart-view {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--tv-bg-primary);
}

.chart-head {
  padding: 11px 13px 7px 16px;
  flex: none;
}

.instrument-line, .instrument-name, .legend, .volume-key, .chart-foot, .foot-actions, .foot-info, .chart-foot button {
  display: flex;
  align-items: center;
}

.instrument-line {
  gap: 8px;
  color: #adb7c9;
}

.instrument-name {
  padding: 0;
  gap: 8px;
  color: var(--tv-text-primary);
  min-width: 0;
}

.instrument-name:hover h1 {
  color: var(--tv-accent);
}

h1 {
  font-size: 16px;
  letter-spacing: -.25px;
  font-weight: 600;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.instrument-line i {
  font-style: normal;
  opacity: .65;
}

.instrument-line b {
  font-size: 13px;
  font-weight: 500;
}

.unit {
  margin-left: auto;
  border: 1px solid var(--tv-border-color);
  color: #b6c0d0;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .6px;
  padding: 2px 6px;
  border-radius: 4px;
}

.legend {
  flex-wrap: wrap;
  gap: 3px 12px;
  margin-top: 5px;
  font-size: 11px;
  font-weight: 500;
}

.legend span {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.legend small, .volume-key span {
  color: var(--tv-text-secondary);
  font-size: 10px;
}

.chart-wrapper {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.volume-key {
  position: absolute;
  z-index: 2;
  left: 14px;
  bottom: calc(17% + 21px);
  gap: 5px;
  color: #b5bfd0;
  font-size: 11px;
  pointer-events: none;
  background: #10141cbb;
  padding: 1px 4px;
  border-radius: 2px;
}

.volume-key b {
  font-weight: 500;
}

.state-layer {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: grid;
  place-items: center;
  background: #10141c55;
  padding: 12px;
}

.chart-state {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 8px;
  padding: 18px 24px;
  max-width: 100%;
  border-radius: 9px;
  background: #191f2bed;
  border: 1px solid var(--tv-border-color);
  color: var(--tv-text-secondary);
  text-align: center;
}

.chart-state strong {
  font-size: 13px;
  color: var(--tv-text-primary);
}

.state-source {
  font-size: 11px;
}

.retry {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--tv-accent);
  border-radius: 4px;
  padding: 4px 9px;
  font-size: 12px;
}

.retry:hover {
  background: var(--tv-selected);
}

.spinner {
  width: 18px;
  height: 18px;
  border: 2px solid var(--tv-border-color);
  border-top-color: var(--tv-accent);
  border-radius: 50%;
  animation: spin .75s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.chart-notice {
  position: absolute;
  left: 50%;
  bottom: 32px;
  transform: translateX(-50%);
  width: max-content;
  max-width: 90%;
  z-index: 11;
  border: 1px solid var(--tv-border-color);
  background: var(--tv-bg-secondary);
  color: var(--tv-text-secondary);
  font-size: 11px;
  padding: 4px 9px;
  border-radius: 4px;
  text-align: center;
}

.chart-foot {
  height: 37px;
  flex-shrink: 0;
  justify-content: space-between;
  gap: 4px;
  border-top: 1px solid var(--tv-border-color);
  background: var(--tv-bg-secondary);
  padding: 0 9px;
}

.foot-actions, .foot-info {
  gap: 2px;
}

.chart-foot button {
  justify-content: center;
  gap: 5px;
  padding: 0 6px;
  height: 27px;
  border-radius: 4px;
  color: #b8c2d2;
  font-size: 11px;
  white-space: nowrap;
}

.chart-foot button:hover {
  background: var(--tv-bg-hover);
  color: white;
}

.chart-foot .icon-btn {
  width: 27px;
}

.chart-foot i {
  width: 1px;
  height: 14px;
  margin: 0 4px;
  background: var(--tv-border-color);
}

.chart-foot time {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: #abb6c8;
  white-space: nowrap;
}

.chart-foot time span {
  color: #919caf;
}

.chart-foot .scale {
  font-weight: 650;
}

.chart-foot .scale.auto {
  color: var(--tv-accent);
}

@media (max-width: 620px) {
  .chart-head {
    padding: 9px 8px 5px;
  }

  .instrument-line {
    gap: 5px;
  }

  h1 {
    font-size: 14px;
  }

  .instrument-name {
    gap: 5px;
  }

  .instrument-line b {
    font-size: 11px;
  }

  .unit {
    font-size: 9px;
  }

  .legend {
    gap: 2px 6px;
    font-size: 10px;
  }

  .legend .bar-change {
    display: none;
  }

  .foot-actions button span {
    display: none;
  }

  .chart-foot {
    padding: 0 4px;
  }
}
</style>
