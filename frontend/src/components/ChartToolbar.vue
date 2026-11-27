<template>
  <div class="tv-toolbar">
    <div class="left">
      <div class="brand">TRADE</div>
      <div class="symbol-block">
        <div class="symbol">{{ market.symbol }}</div>
        <div class="exchange">LBank</div>
      </div>
      <div v-if="lastCandle" class="price-block" :class="priceClass">
        <span class="price">{{ lastCandle.close.toFixed(2) }}</span>
        <span class="change">{{ changeText }}</span>
      </div>
    </div>

    <div class="center">
      <div class="timeframes">
        <button
          v-for="tf in timeframes"
          :key="tf"
          :class="{ active: market.timeframe === tf }"
          @click="$emit('timeframe', tf)"
        >
          {{ tf }}
        </button>
      </div>
    </div>

    <div class="right">
      <div class="live-badge" :class="{ on: market.live }">
        <span class="dot"></span>
        {{ market.live ? 'LIVE' : 'OFF' }}
      </div>
      <button
        class="icon"
        title="Sync 1000 candles from LBank"
        :disabled="market.syncing"
        @click="$emit('sync')"
      >
        {{ market.syncing ? '…' : '⟳' }}
      </button>
      <button class="icon" title="Reset zoom" @click="$emit('reset')">
        ⌂
      </button>
      <button class="icon" title="Go to latest" @click="$emit('latest')">
        ⇒
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { useMarketStore } from '../stores/market_store'
import type { Candle } from '../types'

const market = useMarketStore()

defineEmits<{
  (e: 'timeframe', value: string): void
  (e: 'sync'): void
  (e: 'reset'): void
  (e: 'latest'): void
}>()

const timeframes = ['1m', '5m', '15m', '30m', '1h', '4h', '1d']

const lastCandle = computed<Candle | null>(() =>
  market.candles.length > 0
    ? market.candles[market.candles.length - 1]
    : null,
)

const priceClass = computed(() => {
  const c = lastCandle.value
  if (!c) return ''
  return c.close >= c.open ? 'up' : 'down'
})

const changeText = computed(() => {
  const c = lastCandle.value
  if (!c) return ''
  const diff = c.close - c.open
  const pct = c.open !== 0 ? (diff / c.open) * 100 : 0
  const sign = diff >= 0 ? '+' : ''
  return `${sign}${diff.toFixed(2)} (${sign}${pct.toFixed(2)}%)`
})
</script>

<style scoped>
.tv-toolbar {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 48px;
  padding: 0 12px;
  background: #1e222d;
  border-bottom: 1px solid #2a2e39;
  color: #d1d4dc;
  font-size: 13px;
  flex-shrink: 0;
}

.left,
.center,
.right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.center {
  flex: 1;
  justify-content: center;
}

.brand {
  color: #2962ff;
  font-weight: 800;
  letter-spacing: 2px;
  font-size: 14px;
}

.symbol-block {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
}

.symbol {
  font-weight: 600;
  font-size: 14px;
}

.exchange {
  font-size: 10px;
  color: #787b86;
}

.price-block {
  display: flex;
  flex-direction: column;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.price-block.up .price {
  color: #089981;
}

.price-block.down .price {
  color: #f23645;
}

.price {
  font-weight: 700;
  font-size: 14px;
}

.change {
  font-size: 11px;
  color: #787b86;
}

.timeframes {
  display: flex;
  gap: 2px;
  background: #131722;
  border-radius: 4px;
  padding: 2px;
}

.timeframes button {
  background: transparent;
  border: none;
  color: #787b86;
  padding: 4px 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  border-radius: 3px;
}

.timeframes button:hover {
  color: #d1d4dc;
  background: #2a2e39;
}

.timeframes button.active {
  background: #2962ff;
  color: #ffffff;
}

.live-badge {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 3px;
  background: #2a2e39;
  font-size: 11px;
  font-weight: 700;
  color: #787b86;
}

.live-badge.on {
  color: #089981;
}

.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.live-badge.on .dot {
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.4;
  }
}

.icon {
  background: transparent;
  border: 1px solid #2a2e39;
  color: #d1d4dc;
  width: 32px;
  height: 32px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 14px;
}

.icon:hover:not(:disabled) {
  background: #2a2e39;
}

.icon:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
</style>