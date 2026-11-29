<template>
  <section class="details" aria-label="جزئیات نماد">
    <div class="section-head" dir="rtl"><UiIcon name="chart" :size="15" /><h3>جزئیات نماد</h3></div>
    <div class="detail-title">
      <AssetIcon :ticker="base" />
      <div><strong>{{ market.symbol }}</strong><small>{{ assetInfo(base).name }} · {{ market.exchange.toUpperCase() }}</small></div>
    </div>
    <div class="price numbers">{{ formatPrice(lastPrice) }} <span>{{ quote }}</span></div>
    <div class="detail-change">
      <b class="numbers" :class="change === null ? 'muted' : change >= 0 ? 'positive' : 'negative'">{{ formatChange(change) }}</b>
      <span>تغییر کندل · <bdi>{{ market.timeframe }}</bdi></span>
    </div>
    <svg v-if="points" class="spark" :class="rising ? 'positive' : 'negative'" viewBox="0 0 250 48" preserveAspectRatio="none" role="img" aria-label="روند قیمت بسته شدن کندل‌های اخیر">
      <defs><linearGradient id="detail-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      <polygon :points="'0,48 ' + points + ' 250,48'" fill="url(#detail-fill)" />
      <polyline :points="points" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
    </svg>
    <div class="metrics" dir="rtl">
      <div><span>بیشترین قیمت</span><bdi>{{ formatPrice(bar?.high) }}</bdi></div>
      <div><span>کمترین قیمت</span><bdi>{{ formatPrice(bar?.low) }}</bdi></div>
      <div><span>حجم معاملات</span><bdi>{{ formatVolume(bar?.volume) }} {{ base }}</bdi></div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useMarketStore } from '../stores/market_store'
import { assetInfo, changeSince, formatChange, formatPrice, formatVolume } from '../market_display'
import AssetIcon from './AssetIcon.vue'
import UiIcon from './UiIcon.vue'

const market = useMarketStore()
const base = computed(() => market.symbol.split('/')[0])
const quote = computed(() => market.symbol.split('/')[1])
const recent = computed(() => {
  void market.candleRevision
  return market.candles.slice(-45)
})
const bar = computed(() => recent.value[recent.value.length - 1])
const lastPrice = computed(() => market.livePrice?.price ?? bar.value?.close)
const change = computed(() => changeSince(bar.value?.open, lastPrice.value))
const rising = computed(() => recent.value.length && bar.value.close >= recent.value[0].close)
const points = computed(() => {
  const prices = recent.value.map(candle => candle.close)
  if (prices.length < 2) return ''
  const low = Math.min(...prices)
  const range = Math.max(...prices) - low
  return prices.map((p, i) => {
    const x = i * 250 / (prices.length - 1)
    const y = range ? 44 - (p - low) * 40 / range : 24
    return x.toFixed(1) + ',' + y.toFixed(1)
  }).join(' ')
})
</script>

<style scoped>
.details { padding: 12px 15px 14px; background: var(--tv-bg-secondary); border-top: 3px solid #0b0e15; }
.section-head { display: flex; align-items: center; gap: 6px; color: var(--tv-text-secondary); }
h3 { margin: 0; font-size: 11px; font-weight: 550; }
.detail-title { display: flex; align-items: center; gap: 9px; margin: 12px 0 7px; }
.detail-title .asset-icon { font-size: 20px; }
.detail-title div { display: flex; flex-direction: column; }
.detail-title strong { font-size: 14px; letter-spacing: .3px; }
.detail-title small { font-size: 10px; color: var(--tv-text-secondary); }
.price { font-size: 29px; font-weight: 600; letter-spacing: -1px; line-height: 1.35; }
.price span { font-size: 11px; font-weight: 500; color: var(--tv-text-secondary); letter-spacing: .4px; }
.detail-change { display: flex; align-items: center; gap: 8px; font-size: 10px; color: var(--tv-text-secondary); }
.detail-change b { font-size: 12px; font-weight: 600; }
.spark { display: block; width: 100%; height: 46px; margin: 12px 0 3px; }
.metrics { margin-top: 10px; border-top: 1px solid var(--tv-border-color); padding-top: 5px; }
.metrics div { display: flex; align-items: baseline; justify-content: space-between; padding-top: 4px; gap: 4px; color: var(--tv-text-secondary); font-size: 11px; }
.metrics bdi { color: var(--tv-text-primary); font-size: 11px; font-variant-numeric: tabular-nums; }
</style>
