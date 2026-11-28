
<template>
  <div class="top-navbar">
    <div class="nav-left">
      <div class="logo">TradeMilad</div>

      <button
        type="button"
        class="symbol-search"
        aria-label="Choose symbol"
        @click="searchOpen = true"
      >
        <span class="symbol-name">{{ market.symbol }}</span>
        <span class="exchange">({{ market.exchange }})</span>
        <span class="symbol-chevron" aria-hidden="true">⌄</span>
      </button>

      <label class="timeframe-control">
        <span class="visually-hidden">Timeframe</span>

        <select
          v-model="market.timeframe"
          class="timeframe-select"
          aria-label="TimeFrame"
        >
          <optgroup label="Minute">
            <option
              v-for="option in timeframeGroups.minutes"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </optgroup>

          <optgroup label="Hour">
            <option
              v-for="option in timeframeGroups.hours"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </optgroup>

          <optgroup label="Day & Week">
            <option
              v-for="option in timeframeGroups.days"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </optgroup>

          <optgroup label="Monthly">
            <option
              v-for="option in timeframeGroups.months"
              :key="option.value"
              :value="option.value"
            >
              {{ option.label }}
            </option>
          </optgroup>
        </select>

        <span class="select-chevron" aria-hidden="true"></span>
      </label>
    </div>

    <div class="nav-right">
      <button
        type="button"
        class="nav-btn"
        @click="emit('reset')"
      >
        reset
      </button>

      <button
        type="button"
        class="nav-btn"
        @click="emit('latest')"
      >
        latest
      </button>

      <button
        type="button"
        class="nav-btn icon-btn"
        title="settings"
        aria-label="settings"
      >
        ⚙️
      </button>
    </div>
  </div>

  <SymbolSearchModal
    v-model:open="searchOpen"
    @select="onSelect"
  />
</template>

<script setup lang="ts">
import {
  onBeforeUnmount,
  onMounted,
  ref,
} from 'vue'

import { useMarketStore } from '../stores/market_store'
import SymbolSearchModal from './SymbolSearchModal.vue'

interface TimeframeOption {
  value: string
  label: string
}

const emit = defineEmits<{
  (event: 'reset'): void
  (event: 'latest'): void
}>()

const searchOpen = ref(false)
const market = useMarketStore()

function onSelect(symbol: string): void {
  market.symbol = symbol
}

function handleOpenSymbolSearch(): void {
  searchOpen.value = true
}

onMounted(() => {
  window.addEventListener(
    'trade:open-symbol-search',
    handleOpenSymbolSearch,
  )
})

onBeforeUnmount(() => {
  window.removeEventListener(
    'trade:open-symbol-search',
    handleOpenSymbolSearch,
  )
})

const timeframeGroups: Record<string, TimeframeOption[]> = {
  minutes: [
    { value: '1m', label: '1m' },
    { value: '5m', label: '5m' },
    { value: '15m', label: '15m' },
    { value: '30m', label: '30m' },
  ],

  hours: [
    { value: '1h', label: '1h' },
    { value: '4h', label: '4h' },
  ],

  days: [
    { value: '1d', label: '1d' },
    { value: '1w', label: '1w' },
  ],

  months: [
    { value: '1M', label: '1M' },
  ],
}
</script>

<style scoped>
.top-navbar {
  height: 50px;
  min-height: 50px;

  background-color: var(--tv-bg-secondary);
  border-bottom: 1px solid var(--tv-border-color);

  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;

  padding: 0 16px;
  flex-shrink: 0;
}

.nav-left,
.nav-right {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.logo {
  flex-shrink: 0;

  font-weight: 700;
  font-size: 18px;
  color: var(--tv-accent);

  margin-right: 8px;
}

.symbol-search {
  display: inline-flex;
  align-items: center;
  gap: 6px;

  min-height: 32px;
  padding: 4px 8px;

  border: 1px solid transparent;
  border-radius: 5px;

  background: transparent;
  color: var(--tv-text-primary);

  cursor: pointer;
  white-space: nowrap;
}

.symbol-search:hover {
  background-color: var(--tv-bg-hover);
  border-color: var(--tv-border-color);
}

.symbol-name {
  font-size: 14px;
  font-weight: 650;
}

.exchange {
  color: var(--tv-text-secondary);
  font-size: 11px;
  font-weight: 400;
}

.symbol-chevron,
.select-chevron {
  color: var(--tv-text-secondary);
  font-size: 15px;
  pointer-events: none;
}

.timeframe-control {
  position: relative;

  display: inline-flex;
  align-items: center;

  min-width: 112px;
  height: 34px;

  border: 1px solid var(--tv-border-color);
  border-radius: 5px;

  background: var(--tv-bg-primary);

  transition:
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.timeframe-control:hover,
.timeframe-control:focus-within {
  border-color: var(--tv-accent);
  background: var(--tv-bg-hover);
}

.timeframe-select {
  width: 100%;
  height: 100%;

  appearance: none;
  -webkit-appearance: none;

  border: 0;
  outline: 0;
  border-radius: inherit;

  padding: 0 30px 0 11px;

  background: transparent;
  color: var(--tv-text-primary);

  font: inherit;
  font-size: 13px;
  font-weight: 600;

  cursor: pointer;
}

.timeframe-select option,
.timeframe-select optgroup {
  background: var(--tv-bg-secondary);
  color: var(--tv-text-primary);
}

.select-chevron {
  position: absolute;
  right: 9px;
  top: 50%;
  transform: translateY(-55%);
}

.nav-btn {
  min-height: 32px;
  padding: 6px 10px;

  border: 1px solid transparent;
  border-radius: 5px;

  background: transparent;
  color: var(--tv-text-secondary);

  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}

.nav-btn:hover {
  background-color: var(--tv-bg-hover);
  color: var(--tv-text-primary);
}

.icon-btn {
  width: 34px;
  padding: 0;
  font-size: 15px;
}

.visually-hidden {
  position: absolute;

  width: 1px;
  height: 1px;

  padding: 0;
  margin: -1px;

  overflow: hidden;
  clip: rect(0, 0, 0, 0);

  white-space: nowrap;
  border: 0;
}

@media (max-width: 760px) {
  .top-navbar {
    gap: 8px;
    padding: 0 8px;
  }

  .nav-left,
  .nav-right {
    gap: 6px;
  }

  .logo {
    font-size: 15px;
    margin-right: 2px;
  }

  .nav-btn:not(.icon-btn) {
    padding-inline: 6px;
    font-size: 11px;
  }
}
</style>
