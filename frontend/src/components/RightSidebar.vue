<template>
  <aside class="right-sidebar" aria-label="دیده‌بان بازار">
    <header class="side-head" dir="rtl">
      <div class="side-title"><UiIcon name="list" :size="18" /><h2>دیده‌بان بازار</h2></div>
      <div class="side-actions">
        <button type="button" class="icon-btn add" title="افزودن نماد" aria-label="افزودن نماد" @click="openSearch"><UiIcon name="plus" :size="17" /></button>
        <button type="button" class="icon-btn" title="جستجو در فهرست" aria-label="جستجو در فهرست" :aria-expanded="filterOpen" @click="toggleFilter"><UiIcon name="search" :size="16" /></button>
        <button type="button" class="icon-btn" title="بستن پنل" aria-label="بستن پنل" @click="emit('close')"><UiIcon name="close" :size="15" /></button>
      </div>
    </header>
    <div class="side-scroll">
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

      <section v-if="openPanel" class="list-section" :aria-label="openPanel === 'market' ? 'بازار' : 'واچ‌لیست'">
        <div class="columns" aria-hidden="true"><span>نماد</span><span>آخرین قیمت</span><span>تغییر روز</span></div>
        <div class="list-body">
          <div v-for="row in rows" :key="row.symbol" class="quote-row" :class="{ active: row.symbol === market.symbol }">
            <button type="button" class="quote-button" :aria-label="'نمایش نمودار ' + row.symbol" @click="select(row.symbol)">
              <span class="asset"><AssetIcon :ticker="row.base" /><span><strong>{{ row.base }}</strong><small>{{ row.quote }}</small></span></span>
              <span class="numbers quote-price">{{ formatPrice(row.last) }}</span>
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

      <div class="panels">
        <div v-if="openPanel !== 'market'" class="panel-slot">
          <OrderBookPanel />
        </div>
        <div v-if="openPanel !== 'saved'" class="panel-slot">
          <SymbolDetails />
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowReactive, watch } from 'vue'
import { useMarketStore } from '../stores/market_store'
import { useWatchlistStore } from '../stores/watchlist_store'
import { fetchOlderCandles } from '../services/market_service'
import { changeSince, formatChange, formatPrice } from '../market_display'
import AssetIcon from './AssetIcon.vue'
import UiIcon from './UiIcon.vue'
import SymbolDetails from './SymbolDetails.vue'
import OrderBookPanel from './OrderBookPanel.vue'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ close: [], select: [] }>()
const market = useMarketStore()
const watchlist = useWatchlistStore()

// null = هیچ‌کدام انتخاب نشده؛ هر دو تب بالا باز هستند و OrderBook/SymbolDetails هر دو دیده می‌شوند
const openPanel = ref<'market' | 'saved' | null>(null)
function togglePanel(key: 'market' | 'saved') {
  openPanel.value = openPanel.value === key ? null : key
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

watch([visibleSymbols, () => market.exchange, () => market.symbols.length, () => props.visible, epoch], async ([symbols, exchange, listed, visible], _, onCleanup) => {
  if (!listed || !visible) return
  const aborter = new AbortController()
  onCleanup(() => aborter.abort())
  const now = Date.now()
  const queue = symbols.filter(symbol => now - (quotes.get(exchange + ':' + symbol)?.fetchedAt ?? 0) >= 55_000)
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
    return { symbol, base, quote, last, change: changeSince(dayOpen, last) }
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
.right-sidebar { flex: 0 0 clamp(265px, 23vw, 340px); width: clamp(265px, 23vw, 340px); display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--tv-border-color); background: var(--tv-bg-secondary); }
.side-head, .side-title, .side-actions, .section-tabs, .pages { display: flex; align-items: center; }
.side-head { flex: none; padding: 0 12px; height: 48px; justify-content: space-between; border-bottom: 1px solid var(--tv-hairline); }
.side-title { gap: 7px; }
.side-title svg { color: #acb8ce; }
h2 { font-size: 14px; font-weight: 650; margin: 0; }
.side-actions { direction: ltr; gap: 1px; }
.side-actions .icon-btn { width: 25px; height: 26px; }
.side-actions .add { color: var(--tv-accent); background: var(--tv-selected); }

.side-scroll { flex: 1; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.section-tabs { flex: none; height: 41px; gap: 8px; padding: 0 12px; border-bottom: 1px solid var(--tv-border-color); }
.section-tab { display: flex; align-items: center; gap: 5px; height: 26px; padding: 0 10px; border-radius: 4px; font-size: 12px; color: var(--tv-text-secondary); background: var(--tv-bg-hover); }
.section-tab.open { color: var(--tv-text-primary); box-shadow: inset 0 0 0 1px var(--tv-accent); }
.section-tab b { padding: 0 4px; border-radius: 3px; font-size: 10px; color: #aebbd2; background: var(--tv-bg-primary); }

.list-section { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; border-bottom: 1px solid var(--tv-hairline); }
.list-body { flex: 1 1 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.columns, .quote-button { display: grid; grid-template-columns: minmax(65px, 1fr) minmax(58px, auto) 61px; align-items: center; gap: 5px; padding: 0 15px; text-align: right; }
.columns { flex: none; height: 30px; color: var(--tv-text-secondary); font-size: 10px; border-bottom: 1px solid var(--tv-hairline); }
.columns span:first-child { text-align: left; }
.quote-row { position: relative; border-bottom: 1px solid var(--tv-hairline); }
.quote-row:hover, .quote-row:focus-within { background: var(--tv-bg-hover); }
.quote-row.active { background: #1e2b43; box-shadow: inset 2px 0 #6f99ff; }
.quote-button { width: 100%; height: 42px; }
.asset { display: flex; align-items: center; gap: 7px; text-align: left; min-width: 0; }
.asset > span:last-child { display: flex; flex-direction: column; min-width: 0; }
.asset strong { font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
.asset small { font-size: 9px; line-height: 1.2; color: #9daac0; }
.quote-price, .quote-change { font-size: 12px; font-weight: 550; }
.remove { position: absolute; top: 0; bottom: 0; right: 0; width: 16px; opacity: 0; color: #c8d1df; display: grid; padding: 0; place-items: center; }
.quote-row:hover .remove, .remove:focus-visible { opacity: 1; }
.remove:hover { color: var(--tv-down-color); }
.filter { flex: none; display: block; background: var(--tv-bg-primary); color: var(--tv-text-primary); border: 1px solid var(--tv-border-color); border-radius: 5px; margin: 7px auto; width: calc(100% - 24px); height: 30px; padding: 0 8px; font-size: 12px; }
.empty { display: grid; justify-items: center; gap: 8px; padding: 28px 12px; color: var(--tv-text-secondary); font-size: 12px; }
.empty button { color: var(--tv-accent); }
.list-foot { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 7px 10px; font-size: 10px; color: var(--tv-text-secondary); }
.list-foot button:disabled { opacity: .4; }
.pages { gap: 4px; }

.panels { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.panel-slot { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; border-top: 1px solid var(--tv-hairline); }
.panel-slot > * { flex: none; }

.list-body, .panel-slot { scrollbar-width: thin; scrollbar-color: #2a3446 transparent; }

@media (max-width: 850px) {
  .right-sidebar { position: absolute; right: 0; inset-block: 0; z-index: 120; width: min(330px, 92%); box-shadow: -4px 0 12px #05070c30; }
  .side-scroll { overflow: auto; }
  .list-section, .panel-slot { flex: none; }
  .list-body { overflow: visible; }
  .panel-slot { overflow: visible; }
}
@media (hover: none) { .remove { opacity: 1; } }
</style>