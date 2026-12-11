<template>
  <header class="topbar">
    <div class="brand" aria-label="TradeMilad">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none"><path d="m5 20 6-9 5 7 7-12h5L17 26l-6-8-3 5z" fill="currentColor"/></svg>
      </span>
    </div>
    <i class="rule brand-rule"></i>
    <button type="button" class="symbol" title="جست‌وجوی نماد  /" aria-label="جست‌وجوی نماد"
            @click="openSearch">
      <UiIcon name="search" :size="16"/>
      <strong>{{ market.symbol.replace('/', '') }}</strong>
    </button>
    <i class="rule"></i>
    <div class="intervals" aria-label="بازه زمانی نمودار">
      <button v-for="value in quickIntervals" :key="value" class="quick" type="button"
              :class="{ current: market.timeframe === value }" :aria-pressed="market.timeframe === value"
              :title="'بازه زمانی ' + value" @click="market.timeframe = value">{{ value }}
      </button>
      <label class="interval-select" title="همه بازه‌های زمانی">
        <span class="interval-value" :class="{ extra: !quickIntervals.includes(market.timeframe) }">{{
            market.timeframe
          }}</span>
        <UiIcon name="down" :size="13"/>
        <select v-model="market.timeframe" aria-label="بازه زمانی">
          <option v-for="value in intervals" :key="value" :value="value">{{ value }}</option>
        </select>
      </label>
    </div>
    <i class="rule"></i>
    <div ref="settingsRoot" class="settings-root">
      <button type="button" class="view-control" :class="{ open: settingsOpen }" :aria-expanded="settingsOpen"
              aria-controls="chart-options" aria-label="نمای نمودار" title="نمای نمودار"
              @click="settingsOpen = !settingsOpen">
        <UiIcon :name="selectedStyleIcon" :size="21"/>
        <UiIcon name="down" :size="12"/>
      </button>
      <div v-if="settingsOpen" id="chart-options" class="settings-popover" dir="rtl"
           @keydown.esc.stop="settingsOpen = false">
        <strong>نوع نمودار</strong>
        <button v-for="style in chartStyles" :key="style.label" type="button" :aria-pressed="chartStyle === style.value"
                @click="chartStyle = style.value; settingsOpen = false">
          <UiIcon :name="style.icon" :size="17"/>
          {{ style.label }}
          <UiIcon v-if="chartStyle === style.value" class="tick" name="check" :size="15"/>
        </button>
        <hr/>
        <label><input v-model="volume" type="checkbox"/>نمایش حجم معاملات</label>
        <label><input v-model="heatmap" type="checkbox"/>نقشه لیکوییدیشن</label>
        <label><input v-model="grid" type="checkbox"/>خطوط شبکه</label>
      </div>
    </div>
    <i class="rule"></i>
    <IndicatorControls v-if="indicatorFeed" :feed="indicatorFeed"/>
    <button type="button" class="replay-trigger" title="بازپخش کندل‌ها" aria-label="بازپخش کندل‌ها"
            :aria-pressed="replaying" :disabled="!canReplay && !replaying" @click="emit('replay')">
      <UiIcon name="replay" :size="20"/>
      <span>بازپخش</span>
    </button>
    <button
        type="button"
        class="journal-trigger"
        title="ژورنال معاملاتی"
        aria-label="ژورنال معاملاتی"
        @click="openJournal"
    >
      <UiIcon name="book" :size="18"/>
      <span>ژورنال</span>
    </button>
    <RouterLink class="journal-trigger" to="/github-sync" title="همگام‌سازی GitHub" aria-label="همگام‌سازی GitHub"><UiIcon name="settings" :size="18"/><span>GitHub</span></RouterLink>
    <i class="rule history-control"></i>
    <div class="history-control history-actions">
      <button type="button" class="icon-btn" title="واگرد ترسیم (Ctrl+Z)" aria-label="واگرد ترسیم" :disabled="!canUndo"
              @click="drawingAction('undo')">
        <UiIcon name="undo" :size="17"/>
      </button>
      <button type="button" class="icon-btn" title="بازگردانی ترسیم (Ctrl+Shift+Z)" aria-label="بازگردانی ترسیم"
              :disabled="!canRedo" @click="drawingAction('redo')">
        <UiIcon name="redo" :size="17"/>
      </button>
    </div>
    <div class="top-end">
      <span class="feed" :class="{ connected: market.live, waiting: market.loading || connecting }" role="status">
        <i></i><span>{{
          market.loading || connecting ? 'در حال اتصال' : market.live ? 'متصل به بازار' : 'قطع اتصال'
        }}</span>
      </span>
      <i class="rule"></i>
      <slot/>
      <button class="icon-btn" :class="{ selected: focused }" type="button" title="تمرکز روی نمودار"
              aria-label="تمرکز روی نمودار" :aria-pressed="focused" @click="emit('toggle-focus')">
        <UiIcon :name="focused ? 'collapse' : 'expand'"/>
      </button>
      <button class="icon-btn snapshot" type="button" title="ذخیره تصویر نمودار" aria-label="ذخیره تصویر نمودار"
              :disabled="!canExport" @click="emit('snapshot')">
        <UiIcon name="camera"/>
      </button>
    </div>
  </header>
  <SymbolSearchModal v-model:open="searchOpen" @select="market.symbol = $event"/>
</template>

<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref} from 'vue'
import type {ChartStyle} from '../types/chart-settings'
import type {IndicatorFeed} from '../chart/indicators/calculations'
import {indicatorTimeframes} from '../chart/indicators/timeframes'
import {useMarketStore} from '../stores/market_store'
import SymbolSearchModal from './SymbolSearchModal.vue'
import IndicatorControls from './IndicatorControls.vue'
import UiIcon from './UiIcon.vue'

defineProps<{
  focused: boolean,
  canExport: boolean,
  replaying: boolean,
  canReplay: boolean,
  indicatorFeed?: IndicatorFeed
}>()
const grid = defineModel<boolean>('grid', {required: true})
const volume = defineModel<boolean>('volume', {required: true})
const chartStyle = defineModel<ChartStyle>('chartStyle', {required: true})
const heatmap = defineModel<boolean>('heatmap', {required: true})
const emit = defineEmits<{ 'toggle-focus': [], snapshot: [], replay: [] }>()
const chartStyles = [
  {value: 'candles', label: 'شمعی', icon: 'candles'},
  {value: 'hollow', label: 'شمعی توخالی', icon: 'candles'},
  {value: 'line', label: 'خطی', icon: 'chart'},
  {value: 'area', label: 'ناحیه‌ای', icon: 'area'},
] as const
const selectedStyleIcon = computed(() => chartStyles.find(style => style.value === chartStyle.value)?.icon ?? 'candles')
const canUndo = ref(false)
const canRedo = ref(false)

function openJournal() {
  window.dispatchEvent(new Event('trade:open-journal'))
}

function syncHistory(event: Event) {
  const state = (event as CustomEvent<{ canUndo: boolean, canRedo: boolean }>).detail
  canUndo.value = !!state.canUndo
  canRedo.value = !!state.canRedo
}

function drawingAction(action: 'undo' | 'redo') {
  window.dispatchEvent(new CustomEvent('trade:drawing-action', {detail: {action}}))
}

const market = useMarketStore()
const searchOpen = ref(false)
const settingsOpen = ref(false)
const settingsRoot = ref<HTMLElement | null>(null)
const quickIntervals = ['1m', '5m', '15m', '1h', '4h', '1d']
const intervals = indicatorTimeframes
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
  window.addEventListener('trade:drawing-controls-state', syncHistory)
  window.addEventListener('trade:open-symbol-search', openSearch)
  window.addEventListener('keydown', shortcut)
  window.addEventListener('pointerdown', closeOutside)
})
onBeforeUnmount(() => {
  window.removeEventListener('trade:drawing-controls-state', syncHistory)
  window.removeEventListener('trade:open-symbol-search', openSearch)
  window.removeEventListener('keydown', shortcut)
  window.removeEventListener('pointerdown', closeOutside)
})
</script>

<style scoped>
.topbar {
  height: var(--tv-header-height);
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  background: var(--tv-bg-secondary);
  position: relative;
  z-index: 130;
}

.brand, .symbol, .intervals, .top-end, .view-control, .feed, .interval-select {
  display: inline-flex;
  align-items: center;
}

.brand {
  justify-content: center;
  width: 40px;
  flex: none;
}

.brand-mark {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  color: white;
  background: #3455db;
  border-radius: 50%;
}

.brand-mark svg {
  width: 26px;
  height: 26px;
}

.rule {
  width: 1px;
  height: 21px;
  flex: none;
  background: var(--tv-border-color);
}

.symbol, .quick, .view-control, .interval-select {
  height: 33px;
  border-radius: 5px;
}

.symbol {
  gap: 8px;
  padding: 0 7px;
  min-width: 0;
}

.symbol strong {
  font-size: 14px;
  letter-spacing: .15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.symbol svg, .view-control svg {
  color: #b8c3d6;
}

.intervals {
  flex: none;
  gap: 0;
}

.quick {
  padding: 0 8px;
  font-size: 13px;
  font-weight: 550;
  color: #b8c2d3;
}

.quick.current, .view-control.open {
  color: var(--tv-accent);
}

.quick:hover, .symbol:hover, .interval-select:hover, .view-control:hover {
  background: var(--tv-bg-hover);
}

.interval-select {
  justify-content: center;
  position: relative;
  gap: 4px;
  padding: 0 4px;
  color: var(--tv-text-secondary);
}

.interval-select select {
  position: absolute;
  inset: 0;
  width: 100%;
  opacity: 0;
  cursor: pointer;
}

.interval-select:focus-within {
  outline: 2px solid var(--tv-accent);
}

.interval-value {
  display: none;
  color: var(--tv-accent);
  font-size: 13px;
  font-weight: 600;
}

.interval-value.extra {
  display: inline;
}

.settings-root {
  position: relative;
  flex: none;
}

.view-control {
  padding: 0 7px;
  gap: 7px;
  font-size: 12px;
}

.settings-popover {
  position: absolute;
  z-index: 2;
  top: calc(100% + 8px);
  left: 0;
  width: 205px;
  padding: 9px;
  border-radius: 9px;
  background: var(--tv-surface);
  border: 1px solid var(--tv-border-color);
  box-shadow: 0 12px 32px #05080e70;
}

.settings-popover strong {
  display: block;
  font-size: 13px;
  padding: 4px 7px 8px;
}

.settings-popover label {
  display: flex;
  align-items: center;
  cursor: pointer;
  padding: 8px 7px;
  gap: 9px;
  font-size: 12px;
  border-radius: 5px;
}

.settings-popover label:hover {
  background: var(--tv-bg-hover);
}

.settings-popover input {
  accent-color: var(--tv-accent);
}

.top-end {
  gap: 5px;
  margin-left: auto;
  flex: none;
}

.top-end .rule {
  margin: 0 5px;
}

.feed {
  direction: rtl;
  gap: 7px;
  color: var(--tv-text-secondary);
  font-size: 11px;
  white-space: nowrap;
}

.feed i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #8691a4;
}

.feed.connected i {
  background: var(--tv-up-color);
  box-shadow: 0 0 0 3px #2cb69c19;
}

.feed.waiting i {
  background: #dfac52;
}

.settings-popover button {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 7px;
  width: 100%;
  font-size: 13px;
  border-radius: 4px;
}

.settings-popover button:hover {
  background: var(--tv-bg-hover);
}

.settings-popover .tick {
  margin-inline-start: auto;
  color: var(--tv-accent);
}

.settings-popover hr {
  margin: 5px 0;
  border: 0;
  border-top: 1px solid var(--tv-border-color);
}

.replay-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 33px;
  padding: 0 7px;
  border-radius: 4px;
  font-size: 12px;
}

.replay-trigger[aria-pressed=true] {
  color: var(--tv-accent);
}

.replay-trigger:disabled {
  opacity: .45;
}

.replay-trigger:hover:not(:disabled) {
  background: var(--tv-bg-hover);
}

@media (max-width: 900px) {
  .replay-trigger span {
    display: none;
  }
}

.history-actions {
  display: flex;
}

.icon-btn:disabled {
  opacity: .35;
}

@media (max-width: 980px) {
  .topbar {
    gap: 3px;
  }

  .quick {
    padding: 0 6px;
  }
}

@media (max-width: 850px) {
  .history-control, .feed span, .top-end .rule {
    display: none;
  }

  .top-end {
    gap: 1px;
  }
}

@media (max-width: 650px) {
  .quick, .brand-rule, .view-control svg:last-child {
    display: none;
  }

  .interval-value {
    display: inline;
  }

  .topbar {
    gap: 3px;
    padding: 0 4px;
  }

  .interval-select {
    padding: 0 5px;
  }

  .settings-popover {
    position: fixed;
    top: var(--tv-header-height);
    left: max(8px, calc(50% - 150px));
  }

  .brand {
    width: 30px;
  }

  .brand-mark {
    width: 26px;
    height: 26px;
  }

  .brand-mark svg {
    width: 22px;
  }

  .symbol {
    gap: 4px;
    padding: 0 3px;
  }

  .top-end .icon-btn {
    width: 29px;
  }
}

@media (max-width: 500px) {
  .brand, .feed {
    display: none;
  }

  .view-control, .replay-trigger {
    padding: 0 4px;
  }

  .symbol strong {
    max-width: 98px;
  }
}

@media (max-width: 360px) {
  .topbar {
    gap: 1px;
  }

  .symbol svg {
    display: none;
  }
}

.journal-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 33px;
  padding: 0 9px;
  border: 1px solid var(--tv-border-color);
  border-radius: 5px;
  color: var(--tv-text-primary);
  font-size: 12px;
  white-space: nowrap;
}

.journal-trigger:hover {
  color: var(--tv-accent);
  background: var(--tv-bg-hover);
}

@media (max-width: 650px) {
  .journal-trigger {
    padding: 0 5px;
  }
}
</style>
