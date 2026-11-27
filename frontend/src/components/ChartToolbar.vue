<template>
  <div class="tv-toolbar">
    <div class="left">
      <div class="brand">TRADE</div>

      <div class="symbol-block">
        <label
          class="field-caption"
          for="symbol-combobox"
        >
          Symbol
        </label>

        <input
          id="symbol-combobox"
          class="symbol-input"
          :value="market.symbol"
          :list="symbolListId"
          :disabled="market.symbolsLoading"
          :title="market.symbolsError || 'Select trading pair'"
          autocomplete="off"
          placeholder="Select symbol"
          @change="onSymbolChange"
        />

        <datalist :id="symbolListId">
          <option
            v-for="symbol in market.symbols"
            :key="symbol"
            :value="symbol"
          />
        </datalist>

        <span class="exchange">
          {{ market.symbolsLoading ? 'Loading symbols...' : 'LBank' }}
        </span>
      </div>

      <div
        v-if="lastCandle"
        class="price-block"
        :class="priceClass"
      >
        <span class="price">
          {{ lastCandle.close.toFixed(2) }}
        </span>

        <span class="change">
          {{ changeText }}
        </span>
      </div>
    </div>

    <div class="center">
      <div class="timeframe-block">
        <label
          class="field-caption"
          for="timeframe-combobox"
        >
          Timeframe
        </label>

        <select
          id="timeframe-combobox"
          class="timeframe-select"
          :value="market.timeframe"
          @change="onTimeframeChange"
        >
          <optgroup label="REST + WebSocket">
            <option
              v-for="tf in supportedTimeframes"
              :key="tf.value"
              :value="tf.value"
            >
              {{ tf.label }}
            </option>
          </optgroup>

          <optgroup label="REST only - No live stream">
            <option value="8h" disabled>
              8h
            </option>
            <option value="12h" disabled>
              12h
            </option>
          </optgroup>

          <optgroup label="WebSocket only - No history">
            <option value="1y" disabled>
              1y
            </option>
          </optgroup>
        </select>
      </div>
    </div>

    <div class="right">
      <div
        class="live-badge"
        :class="{ on: market.live }"
      >
        <span class="dot"></span>
        {{ market.live ? 'LIVE' : 'OFF' }}
      </div>

      <button
        class="icon"
        title="Sync candles from LBank"
        :disabled="market.syncing"
        @click="$emit('sync')"
      >
        {{ market.syncing ? '…' : '⟳' }}
      </button>

      <button
        class="icon"
        title="Reset zoom"
        @click="$emit('reset')"
      >
        ⌂
      </button>

      <button
        class="icon"
        title="Go to latest"
        @click="$emit('latest')"
      >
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

const emit = defineEmits<{
  (e: 'timeframe', value: string): void
  (e: 'symbol', value: string): void
  (e: 'sync'): void
  (e: 'reset'): void
  (e: 'latest'): void
}>()

const symbolListId = 'lbank-symbol-options'

const supportedTimeframes = [
  { value: '1m', label: '1m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '30m', label: '30m' },
  { value: '1h', label: '1h' },
  { value: '4h', label: '4h' },
  { value: '1d', label: '1d' },
  { value: '1w', label: '1w' },
  { value: '1M', label: '1M' },
]

const lastCandle = computed<Candle | null>(() =>
  market.candles.length > 0
    ? market.candles[market.candles.length - 1]
    : null,
)

const priceClass = computed(() => {
  const candle = lastCandle.value

  if (!candle) return ''

  return candle.close >= candle.open
    ? 'up'
    : 'down'
})

const changeText = computed(() => {
  const candle = lastCandle.value

  if (!candle) return ''

  const diff = candle.close - candle.open

  const percentage =
    candle.open !== 0
      ? (diff / candle.open) * 100
      : 0

  const sign = diff >= 0 ? '+' : ''

  return (
    `${sign}${diff.toFixed(2)} ` +
    `(${sign}${percentage.toFixed(2)}%)`
  )
})

function onTimeframeChange(event: Event): void {
  const target = event.target as HTMLSelectElement
  const value = target.value

  if (value) {
    emit('timeframe', value)
  }
}

function onSymbolChange(event: Event): void {
  const target = event.target as HTMLInputElement

  const selected = market.symbols.find(
    item =>
      item.toUpperCase() === target.value.trim().toUpperCase(),
  )

  if (!selected) {
    target.value = market.symbol
    return
  }

  emit('symbol', selected)
}
</script>

<style scoped>
.tv-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 58px;
  padding: 4px 12px;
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
  gap: 14px;
}

.left {
  min-width: 0;
}

.center {
  flex: 1;
  justify-content: center;
}

.right {
  flex-shrink: 0;
}

.brand {
  color: #2962ff;
  font-weight: 800;
  letter-spacing: 2px;
  font-size: 14px;
}

.symbol-block,
.timeframe-block {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.field-caption {
  color: #787b86;
  font-size: 10px;
  line-height: 1;
}

.symbol-input,
.timeframe-select {
  height: 27px;
  background: #131722;
  border: 1px solid #2a2e39;
  border-radius: 4px;
  color: #d1d4dc;
  padding: 3px 8px;
  font-size: 12px;
  font-weight: 600;
  outline: none;
}

.symbol-input {
  width: 120px;
  text-transform: uppercase;
}

.timeframe-select {
  min-width: 110px;
  cursor: pointer;
}

.symbol-input:focus,
.timeframe-select:focus {
  border-color: #2962ff;
}

.symbol-input:disabled {
  opacity: 0.5;
  cursor: wait;
}

.exchange {
  font-size: 10px;
  color: #787b86;
  line-height: 1;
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

@media (max-width: 760px) {
  .tv-toolbar {
    gap: 8px;
    flex-wrap: wrap;
    padding: 6px;
  }

  .left,
  .center,
  .right {
    gap: 8px;
  }

  .center {
    order: 3;
    width: 100%;
    justify-content: flex-start;
  }
}
</style>