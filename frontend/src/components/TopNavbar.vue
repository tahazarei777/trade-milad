<template>
  <header class="topbar">
    <div class="brand" aria-label="TradeMilad">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none"><path d="m5 20 6-9 5 7 7-12h5L17 26l-6-8-3 5z" fill="currentColor"/></svg>
      </span>
      <span class="wordmark">Trade<span>Milad</span></span>
    </div>
    <i class="rule brand-rule"></i>
    <button type="button" class="symbol" title="جست‌وجوی نماد  /" aria-label="جست‌وجوی نماد"
      @click="openSearch">
      <UiIcon name="search" :size="16" /><strong>{{ market.symbol.replace('/', '') }}</strong><kbd>/</kbd>
    </button>
    <i class="rule"></i>
    <div class="intervals" aria-label="بازه زمانی نمودار">
      <button v-for="value in quickIntervals" :key="value" class="quick" type="button"
        :class="{ current: market.timeframe === value }" :aria-pressed="market.timeframe === value"
        :title="'بازه زمانی ' + value" @click="market.timeframe = value">{{ value }}</button>
      <label class="interval-select" title="همه بازه‌های زمانی">
        <span class="interval-value" :class="{ extra: !quickIntervals.includes(market.timeframe) }">{{ market.timeframe }}</span>
        <UiIcon name="down" :size="13" />
        <select v-model="market.timeframe" aria-label="بازه زمانی">
          <option v-for="value in intervals" :key="value" :value="value">{{ value }}</option>
        </select>
      </label>
    </div>
    <IndicatorControls :candles="market.candles" :revision="market.candleRevision" :timeframe="market.timeframe" />
    <i class="rule"></i>
    <div ref="settingsRoot" class="settings-root">
      <button type="button" class="view-control" :class="{ open: settingsOpen }" :aria-expanded="settingsOpen"
        aria-controls="chart-options" aria-label="نمای نمودار" title="نمای نمودار" @click="settingsOpen = !settingsOpen">
        <UiIcon name="candles" /><span>نمای نمودار</span><UiIcon name="down" :size="12" />
      </button>
      <div v-if="settingsOpen" id="chart-options" class="settings-popover" dir="rtl" @keydown.esc.stop="settingsOpen = false">
        <strong>نمای نمودار</strong>
        <label><input v-model="hollow" type="checkbox" />کندل‌های توخالی</label>
        <label><input v-model="volume" type="checkbox" />نمایش حجم معاملات</label>
        <label><input v-model="grid" type="checkbox" />خطوط شبکه</label>
      </div>
    </div>
    <div class="top-end">
      <span class="feed" :class="{ connected: market.live, waiting: market.loading || connecting }" role="status">
        <i></i><span>{{ market.loading || connecting ? 'در حال اتصال' : market.live ? 'متصل به بازار' : 'قطع اتصال' }}</span>
      </span>
      <i class="rule"></i>
      <button class="icon-btn" :class="{ selected: focused }" type="button" title="تمرکز روی نمودار"
        aria-label="تمرکز روی نمودار" :aria-pressed="focused" @click="emit('toggle-focus')">
        <UiIcon :name="focused ? 'collapse' : 'expand'" />
      </button>
      <button class="icon-btn" :class="{ selected: sidebarOpen }" type="button" title="دیده‌بان بازار"
        aria-label="دیده‌بان بازار" :aria-expanded="sidebarOpen" @click="emit('toggle-sidebar')">
        <UiIcon name="panel" />
      </button>
    </div>
  </header>
  <SymbolSearchModal v-model:open="searchOpen" @select="market.symbol = $event" />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useMarketStore } from '../stores/market_store'
import SymbolSearchModal from './SymbolSearchModal.vue'
import IndicatorControls from './IndicatorControls.vue'
import UiIcon from './UiIcon.vue'

defineProps<{ focused: boolean, sidebarOpen: boolean }>()
const grid = defineModel<boolean>('grid', { required: true })
const volume = defineModel<boolean>('volume', { required: true })
const hollow = defineModel<boolean>('hollow', { required: true })
const emit = defineEmits<{ 'toggle-focus': [], 'toggle-sidebar': [] }>()
const market = useMarketStore()
const searchOpen = ref(false)
const settingsOpen = ref(false)
const settingsRoot = ref<HTMLElement | null>(null)
const quickIntervals = ['1m', '5m', '15m', '1h', '4h', '1d']
const intervals = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M']
const connecting = computed(() => ['connecting', 'reconnecting'].includes(market.connectionStatus))

function openSearch() {
  settingsOpen.value = false
  searchOpen.value = true
}
function shortcut(event: KeyboardEvent) {
  if (event.key === 'Escape') settingsOpen.value = false
  if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey || searchOpen.value) return
  if (event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable="true"]')) return
  event.preventDefault()
  openSearch()
}
function closeOutside(event: PointerEvent) {
  if (event.target instanceof Node && !settingsRoot.value?.contains(event.target)) settingsOpen.value = false
}
onMounted(() => {
  window.addEventListener('trade:open-symbol-search', openSearch)
  window.addEventListener('keydown', shortcut)
  window.addEventListener('pointerdown', closeOutside)
})
onBeforeUnmount(() => {
  window.removeEventListener('trade:open-symbol-search', openSearch)
  window.removeEventListener('keydown', shortcut)
  window.removeEventListener('pointerdown', closeOutside)
})
</script>

<style scoped>
.topbar { height: 54px; flex: none; display: flex; align-items: center; gap: 11px; padding: 0 13px; background: var(--tv-bg-secondary); border-bottom: 1px solid var(--tv-border-color); position: relative; z-index: 130; }
.brand, .symbol, .intervals, .top-end, .view-control, .feed, .interval-select { display: inline-flex; align-items: center; }
.brand { gap: 9px; flex: none; }
.brand-mark { width: 30px; height: 30px; display: grid; place-items: center; color: white; background: #3c6cf4; border-radius: 8px; }
.brand-mark svg { width: 26px; height: 26px; }
.wordmark { font-size: 17px; font-weight: 720; letter-spacing: -.8px; }
.wordmark span { font-weight: 450; }
.rule { width: 1px; height: 21px; flex: none; background: var(--tv-border-color); }
.symbol, .quick, .view-control, .interval-select { height: 33px; border-radius: 5px; }
.symbol { gap: 8px; padding: 0 7px; min-width: 0; }
.symbol strong { font-size: 14px; letter-spacing: .15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.symbol svg, .view-control svg { color: #b8c3d6; }
.symbol kbd { border: 1px solid #3b4352; border-radius: 3px; padding: 0 4px; color: #a0aabe; font-size: 11px; line-height: 16px; }
.intervals { flex: none; gap: 2px; }
.quick { padding: 0 8px; font-size: 13px; font-weight: 550; color: #b8c2d3; }
.quick.current, .view-control.open { color: var(--tv-accent); background: var(--tv-selected); }
.quick:hover, .symbol:hover, .interval-select:hover, .view-control:hover { background: var(--tv-bg-hover); }
.interval-select { justify-content: center; position: relative; gap: 4px; padding: 0 4px; color: var(--tv-text-secondary); }
.interval-select select { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
.interval-select:focus-within { outline: 2px solid var(--tv-accent); }
.interval-value { display: none; color: var(--tv-accent); font-size: 13px; font-weight: 600; }
.interval-value.extra { display: inline; }
.settings-root { position: relative; flex: none; }
.view-control { padding: 0 7px; gap: 7px; font-size: 12px; }
.settings-popover { position: absolute; z-index: 2; top: calc(100% + 8px); left: 0; width: 205px; padding: 9px; border-radius: 9px; background: var(--tv-surface); border: 1px solid var(--tv-border-color); box-shadow: 0 12px 32px #05080e70; }
.settings-popover strong { display: block; font-size: 13px; padding: 4px 7px 8px; }
.settings-popover label { display: flex; align-items: center; cursor: pointer; padding: 8px 7px; gap: 9px; font-size: 12px; border-radius: 5px; }
.settings-popover label:hover { background: var(--tv-bg-hover); }
.settings-popover input { accent-color: var(--tv-accent); }
.top-end { gap: 5px; margin-left: auto; flex: none; }
.top-end .rule { margin: 0 5px; }
.feed { direction: rtl; gap: 7px; color: var(--tv-text-secondary); font-size: 11px; white-space: nowrap; }
.feed i { width: 7px; height: 7px; border-radius: 50%; background: #8691a4; }
.feed.connected i { background: var(--tv-up-color); box-shadow: 0 0 0 3px #2cb69c19; }
.feed.waiting i { background: #dfac52; }
@media (max-width: 1060px) { .topbar { gap: 7px; } .wordmark { display: none; } }
@media (max-width: 760px) { .feed, .top-end .rule, .symbol kbd, .view-control span { display: none; } .topbar { padding: 0 8px; gap: 5px; } .quick { padding: 0 6px; } }
@media (max-width: 590px) { .quick, .view-control svg:last-child { display: none; } .interval-value { display: inline; } .interval-select { padding: 0 6px; } .topbar { height: 48px; } .settings-popover { left: auto; right: -36px; } }
@media (max-width: 370px) { .brand-rule { display: none; } .topbar { gap: 3px; } .top-end { gap: 0; } }
</style>
