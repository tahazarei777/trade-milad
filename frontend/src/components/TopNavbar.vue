<template>
  <div class="top-navbar">
    <div class="nav-left">
      <div class="logo">TradeMilad</div>
      <div class="symbol-search" @click="searchOpen = true">
        <span class="symbol-name">{{ market.symbol }}</span>
        <span class="exchange">({{ market.exchange }})</span>
      </div>
      <div class="timeframe-selector">
        <button
          v-for="tf in timeframes"
          :key="tf"
          :class="{ active: market.timeframe === tf }"
          @click="market.timeframe = tf"
        >
          {{ tf }}
        </button>
      </div>
    </div>
    <div class="nav-right">
      <button class="nav-btn" @click="$emit('reset')">بازنشانی نما</button>
      <button class="nav-btn" @click="$emit('latest')">آخرین قیمت</button>
      <button class="nav-btn icon-btn" title="تنظیمات">⚙️</button>
    </div>
  </div>
  <SymbolSearchModal v-model:open="searchOpen" @select="onSelect" />
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useMarketStore } from '../stores/market_store'
import SymbolSearchModal from './SymbolSearchModal.vue'

const searchOpen = ref(false)
const market = useMarketStore()

function onSelect(symbol: string): void {
  market.symbol = symbol
}

// Use the exact timeframe identifiers accepted by the backend.
const timeframes = ['1m', '5m', '15m', '1h', '4h', '1d']

defineEmits<{
  (e: 'reset'): void
  (e: 'latest'): void
}>()
</script>

<style scoped>
.top-navbar {
  height: 50px;
  background-color: var(--tv-bg-secondary);
  border-bottom: 1px solid var(--tv-border-color);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  flex-shrink: 0;
}

.nav-left,
.nav-right {
  display: flex;
  align-items: center;
  gap: 16px;
}

.logo {
  font-weight: 700;
  font-size: 18px;
  color: var(--tv-accent);
  margin-right: 16px;
}

.symbol-search {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-weight: 600;
  font-size: 16px;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
}

.symbol-search:hover {
  background-color: var(--tv-bg-hover);
}

.exchange {
  font-size: 12px;
  color: var(--tv-text-secondary);
  font-weight: 400;
}

.timeframe-selector {
  display: flex;
  gap: 2px;
  background-color: var(--tv-bg-primary);
  padding: 2px;
  border-radius: 4px;
}

.timeframe-selector button {
  background: transparent;
  border: none;
  color: var(--tv-text-secondary);
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  transition: all 0.2s;
}

.timeframe-selector button:hover {
  color: var(--tv-text-primary);
}

.timeframe-selector button.active {
  background-color: var(--tv-bg-hover);
  color: var(--tv-text-primary);
}

.nav-btn {
  background: transparent;
  border: none;
  color: var(--tv-text-secondary);
  padding: 6px 12px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
}

.nav-btn:hover {
  background-color: var(--tv-bg-hover);
  color: var(--tv-text-primary);
}
</style>
