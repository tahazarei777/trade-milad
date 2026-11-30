<template>
  <aside class="right-sidebar" :aria-label="panelTitle">
    <header class="side-head" dir="rtl">
      <div class="side-title"><h2>{{ panelTitle }}</h2></div>
      <div class="side-actions">
        <button v-if="panel === 'watchlist'" type="button" class="icon-btn add" title="افزودن نماد" aria-label="افزودن نماد" @click="openSearch"><UiIcon name="plus" :size="17" /></button>
        <button v-if="panel === 'watchlist'" type="button" class="icon-btn" title="جستجو در فهرست" aria-label="جستجو در فهرست" :aria-expanded="filterOpen" @click="toggleFilter"><UiIcon name="search" :size="16" /></button>
        <button type="button" class="icon-btn" title="بستن پنل" aria-label="بستن پنل" @click="emit('close')"><UiIcon name="close" :size="15" /></button>
      </div>
    </header>
    <div v-if="panel === 'watchlist'" class="side-scroll">
      <div class="section-tabs" dir="rtl">
        <button type="button" class="section-tab" :class="{ open: openPanel === 'market' }" @click="togglePanel('market')">
          بازار
        </button>
        <button type="button" class="section-tab" :class="{ open: openPanel === 'saved' }" @click="togglePanel('saved')">
          واچ‌لیست <b>{{ watchlist.count }}</b>
        </button>
      </div>

      <input v-if="filterOpen" ref="filterInput" v-model="query" class="filter" type="search" dir="auto"
        placeholder="جستجو در فهرست…" aria-label="فیلتر نمادها" @keydown.esc.stop="toggleFilter" />

      <section class="list-section" :aria-label="openPanel === 'market' ? 'بازار' : 'واچ‌لیست'">
        <div class="columns" aria-hidden="true"><span>نماد</span><span>آخرین</span><span>تغییر</span><span>تغییر ٪</span></div>
        <div class="list-body">
          <div v-for="row in rows" :key="row.symbol" class="quote-row" :class="{ active: row.symbol === market.symbol }">
            <button type="button" class="quote-button" :aria-label="'نمایش نمودار ' + row.symbol" @click="select(row.symbol)">
              <span class="asset"><AssetIcon :ticker="row.base" /><strong>{{ row.base }}<small>{{ row.quote }}</small></strong></span>
              <span class="numbers quote-price" :title="formatPrice(row.last)">{{ formatPrice(row.last) }}</span>
              <span class="numbers quote-change" :title="formatDelta(row.delta)" :class="row.delta == null ? 'muted' : row.delta >= 0 ? 'positive' : 'negative'">{{ formatDelta(row.delta) }}</span>
              <span class="numbers quote-change" :class="row.change === null ? 'muted' : row.change >= 0 ? 'positive' : 'negative'">{{ formatChange(row.change) }}</span>
            </button>
            <button v-if="openPanel === 'saved'" type="button" class="remove" :aria-label="'حذف ' + row.symbol" :title="'حذف ' + row.symbol" @click="watchlist.removeSymbol(row.symbol)"><UiIcon name="close" :size="12" /></button>
          </div>
          <div v-if="!rows.length" class="empty" dir="rtl">
            <UiIcon :name="openPanel === 'saved' && !query ? 'bookmark' : 'search'" :size="23" />
            <span>{{ openPanel === 'saved' && !watchlist.count ? 'واچ‌لیست شما خالی است' : 'نمادی پیدا نشد' }}</span>
            <button v-if="openPanel === 'saved' && !watchlist.count" type="button" @click="openSearch">افزودن نماد</button>
          </div>
        </div>
        <div v-if="pages > 1 || (openPanel === 'saved' && watchlist.count)" class="list-foot" dir="rtl">
          <button v-if="openPanel === 'saved' && watchlist.count" type="button" @click="clearWatchlist">حذف همه</button>
          <div v-if="pages > 1" class="pages">
            <button type="button" :disabled="page === 0" @click="page--">قبلی</button>
            <span>{{ page + 1 }} / {{ pages }}</span>
            <button type="button" :disabled="page + 1 >= pages" @click="page++">بعدی</button>
          </div>
        </div>
      </section>

      <div class="details-slot"><SymbolDetails /></div>
    </div>
    <div v-else-if="panel === 'book'" class="panel-scroll">
      <OrderBookPanel v-if="visible" />
    </div>
    <section v-else-if="identity" class="data-window" aria-label="اطلاعات کندل">
      <div class="data-symbol"><AssetIcon :ticker="identity[1].split('/')[0]" /><strong>{{ identity[1] }}</strong><span>{{ identity[2] }}</span></div>
      <dl dir="rtl">
        <div><dt>زمان کندل (UTC)</dt><dd>{{ bar ? new Date(bar.time * 1000).toISOString().slice(0, 16).replace('T', ' ') : '—' }}</dd></div>
        <div v-for="field in fields" :key="field.key"><dt>{{ field.label }}</dt><dd>{{ formatPrice(bar?.[field.key]) }}</dd></div>
        <div><dt>حجم معاملات</dt><dd>{{ formatVolume(bar?.volume) }}</dd></div>
      </dl>
    </section>
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'
import { useMarketStore } from '../stores/market_store'
import { useWatchlistStore } from '../stores/watchlist_store'
import { fetchOlderCandles } from '../services/market_service'
import { changeSince, formatChange, formatDelta, formatPrice, formatVolume } from '../market_display'
import AssetIcon from './AssetIcon.vue'
import UiIcon from './UiIcon.vue'
import SymbolDetails from './SymbolDetails.vue'
import OrderBookPanel from './OrderBookPanel.vue'

import type { Candle, WorkspacePanel } from '../types'

const props = defineProps<{ visible: boolean, panel: WorkspacePanel, bar?: Candle, identity?: string[] }>()
const panelTitle = computed(() => ({ watchlist: 'دیده‌بان بازار', book: 'عمق بازار', data: 'پنجره داده‌ها' })[props.panel])
const fields = [
  { key: 'open', label: 'باز شدن' }, { key: 'high', label: 'بیشترین' },
  { key: 'low', label: 'کمترین' }, { key: 'close', label: 'بسته شدن' },
] as const
const emit = defineEmits<{ close: [], select: [] }>()
const market = useMarketStore()
const watchlist = useWatchlistStore()

const openPanel = ref<'market' | 'saved'>('market')
function togglePanel(key: 'market' | 'saved') {
  openPanel.value = key
  query.value = ''
  page.value = 0
}

const query = ref('')
const filterInput = ref<HTMLInputElement | null>(null)
const filterOpen = ref(false)
const page = ref(0)
const pageSize = 8
const curated = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT', 'DOGE/USDT', 'ADA/USDT']
const available = computed(() => {
  if (openPanel.value === 'saved') return watchlist.symbols
  if (!market.symbols.length) return curated
  const listed = curated.filter(symbol => market.symbols.includes(symbol))
  return listed.length ? listed : market.symbols.slice(0, pageSize)
})
const filtered = computed(() => available.value.filter(symbol => symbol.includes(query.value.trim().toUpperCase())))
const pages = computed(() => Math.ceil(filtered.value.length / pageSize))
watch([openPanel, query], () => { page.value = 0 }, { flush: 'sync' })
watch(pages, n => { page.value = Math.min(page.value, Math.max(0, n - 1)) }, { flush: 'sync' })
const visibleSymbols = computed(() => filtered.value.slice(page.value * pageSize, (page.value + 1) * pageSize))

interface DailyQuote { open: number; close: number; barTime: number; fetchedAt: number }
const quotes = shallowReactive(new Map<string, DailyQuote>())
const epoch = ref(0)
let timer: number | undefined

watch([() => visibleSymbols.value.join('|'), () => market.exchange, () => props.visible && props.panel === 'watchlist', epoch], async ([, exchange, visible], _, onCleanup) => {
  if (!visible) return
  const aborter = new AbortController()
  onCleanup(() => aborter.abort())
  const now = Date.now()
  const queue = visibleSymbols.value.filter(symbol => now - (quotes.get(exchange + ':' + symbol)?.fetchedAt ?? 0) >= 55_000)
  async function readQuotes() {
    while (queue.length && !aborter.signal.aborted) {
      const symbol = queue.shift()!
      try {
        const { candles } = await fetchOlderCandles({
          exchange, symbol, timeframe: '1d', limit: 2, before: Math.floor(now / 1000) + 1,
        }, aborter.signal)
        const bar = candles[candles.length - 1]
        if (bar && !aborter.signal.aborted) {
          quotes.set(exchange + ':' + symbol, { open: bar.open, close: bar.close, barTime: bar.time, fetchedAt: Date.now() })
        }
      } catch {
        // Other symbols can still be displayed when one daily quote is unavailable.
        if (!aborter.signal.aborted) quotes.delete(exchange + ':' + symbol)
      }
    }
  }
  await Promise.all([readQuotes(), readQuotes()])
}, { immediate: true })

const rows = computed(() => {
  void market.candleRevision
  return visibleSymbols.value.map(symbol => {
    const daily = quotes.get(market.exchange + ':' + symbol)
    const activeBar = symbol === market.symbol ? market.candles[market.candles.length - 1] : undefined
    const tick = symbol === market.symbol ? market.livePrice?.price : undefined
    const last = tick ?? activeBar?.close ?? daily?.close
    const dayOpen = daily && Date.now() / 1000 < daily.barTime + 86_400 ? daily.open : undefined
    const [base, quote] = symbol.split('/')
    return { symbol, base, quote, last, delta: dayOpen != null && last != null ? last - dayOpen : null, change: changeSince(dayOpen, last) }
  })
})
onMounted(() => { timer = window.setInterval(() => { epoch.value++ }, 60_000) })
onBeforeUnmount(() => window.clearInterval(timer))

function openSearch() { window.dispatchEvent(new Event('trade:open-symbol-search')) }
function select(symbol: string) {
  market.symbol = symbol
  query.value = ''
  emit('select')
}
async function toggleFilter() {
  filterOpen.value = !filterOpen.value
  query.value = ''
  await nextTick()
  filterInput.value?.focus()
}
function clearWatchlist() {
  if (window.confirm('همه نمادها از واچ‌لیست حذف شوند؟')) watchlist.clearWatchlist()
}
</script>

<style scoped>
.right-sidebar { flex: 0 0 clamp(290px, 23vw, 365px); width: clamp(290px, 23vw, 365px); min-height: 0; display: flex; flex-direction: column; background: var(--tv-bg-secondary); border-radius: 3px; }
.side-head, .side-actions, .section-tabs, .pages { display: flex; align-items: center; }
.side-head { flex: none; padding: 0 12px; height: 46px; justify-content: space-between; }
h2 { margin: 0; font-size: 16px; font-weight: 600; }
.side-actions { direction: ltr; gap: 2px; } .side-actions button { width: 27px; height: 29px; }
.side-scroll { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.section-tabs { flex: none; gap: 15px; padding: 0 13px; border-bottom: 1px solid var(--tv-hairline); }
.section-tab { display: flex; align-items: center; gap: 5px; height: 31px; padding: 0 1px; border-bottom: 2px solid transparent; color: var(--tv-text-secondary); font-size: 12px; }
.section-tab.open { color: var(--tv-text-primary); border-color: var(--tv-accent); }
.section-tab b { font-size: 10px; }
.list-section { flex: 1; min-height: 104px; display: flex; flex-direction: column; }
.list-body, .details-slot, .panel-scroll, .data-window { overflow: auto; overscroll-behavior: contain; min-height: 0; }
.list-body { flex: 1; }
.columns, .quote-button { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, .9fr) minmax(0, .82fr); align-items: center; gap: 5px; padding: 0 11px; text-align: right; }
.columns { height: 30px; flex: none; border-bottom: 1px solid var(--tv-hairline); font-size: 11px; color: var(--tv-text-secondary); }
.columns span:first-child { text-align: left; }
.quote-row { position: relative; border-bottom: 1px solid var(--tv-hairline); }
.quote-row:hover, .quote-row:focus-within { background: var(--tv-bg-hover); }
.quote-row.active { outline: 1px solid #4b75be; outline-offset: -1px; background: #1d2a40; }
.quote-button { width: 100%; height: 34px; font-size: 12px; }
.asset { display: flex; align-items: center; gap: 6px; min-width: 0; }
.asset .asset-icon { font-size: 13px; }
.asset strong { overflow: hidden; text-overflow: ellipsis; font-size: 12px; font-weight: 600; }
.asset small { font-size: 10px; font-weight: 400; color: var(--tv-text-secondary); }
.quote-price, .quote-change { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.remove { position: absolute; top: 0; right: 0; bottom: 0; width: 22px; padding: 0; opacity: 0; display: grid; place-items: center; background: var(--tv-bg-hover); }
.quote-row:hover .remove, .remove:focus-visible { opacity: 1; }
.filter { align-self: stretch; margin: 6px 12px; padding: 5px 8px; color: var(--tv-text-primary); border: 1px solid var(--tv-border-color); border-radius: 4px; background: var(--tv-bg-secondary); }
.empty { display: grid; justify-items: center; gap: 8px; padding: 19px 10px; font-size: 12px; color: var(--tv-text-secondary); }
.empty button { color: var(--tv-accent); }
.list-foot { display: flex; justify-content: space-between; padding: 5px 10px; font-size: 11px; }
.pages { gap: 4px; } .pages button:disabled { opacity: .45; }
.details-slot { flex: 0 1 auto; max-height: 50%; border-top: 3px solid var(--tv-separator); }
.panel-scroll { flex: 1; } .data-window { padding: 12px 15px; border-top: 1px solid var(--tv-hairline); }
.data-symbol { display: flex; gap: 8px; align-items: center; } .data-symbol span { color: var(--tv-text-secondary); }
dl { margin: 15px 0; } dl div { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 0; border-bottom: 1px solid var(--tv-hairline); font-size: 13px; }
dt { color: var(--tv-text-secondary); } dd { margin: 0; direction: ltr; font-variant-numeric: tabular-nums; }
@media (max-width: 850px) {
  .right-sidebar { position: absolute; inset: 0 0 0 auto; z-index: 120; width: min(365px, 100%); box-shadow: -4px 0 18px #0004; }
}
@media (hover: none) {
  .quote-row:has(.remove) .quote-button { padding-right: 23px; }
  .remove { opacity: 1; width: 18px; background: transparent; }
}
</style>
