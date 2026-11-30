<template>
  <section class="order-book" dir="rtl" aria-label="دفتر سفارشات">
    <header class="book-head">
      <button class="book-title" type="button" @click="expanded = !expanded" :aria-expanded="expanded">
        <span class="chevron">{{ expanded ? '▾' : '▸' }}</span>
        <strong>دفتر سفارشات</strong>
        <span class="market-tag">SPOT</span>
      </button>
      <div class="book-tools">
        <select v-model.number="rowCount" aria-label="تعداد ردیف‌ها">
          <option :value="5">5</option><option :value="10">10</option><option :value="15">15</option><option :value="25">25</option><option :value="50">50</option>
        </select>
        <span class="connection" :class="status" :title="statusText">●</span>
      </div>
    </header>
    <div v-if="expanded" class="book-body">
      <div v-if="!book && status !== 'connected'" class="book-state">
        {{ status === 'reconnecting' ? 'اتصال مجدد به LBank…' : status === 'connecting' ? 'در حال اتصال…' : 'در انتظار داده دفتر سفارشات…' }}
      </div>
      <template v-if="book">
        <div class="book-columns"><span>قیمت ({{ quote }})</span><span>مقدار ({{ base }})</span><span>مجموع</span></div>
        <div class="levels asks">
          <div v-for="level in displayedAsks" :key="'a'+level.price" class="level">
            <span class="depth-bar" :style="{ width: barWidth(level.total) }"></span>
            <b class="price">{{ fmt(level.price) }}</b><span>{{ fmtQty(level.quantity) }}</span><span>{{ fmtQty(level.total) }}</span>
          </div>
        </div>
        <div class="mid-price">
          <strong>{{ fmt(midPrice) }}</strong>
          <small>اسپرد {{ fmt(spread) }} <span>({{ spreadPercent }})</span></small>
        </div>
        <div class="levels bids">
          <div v-for="level in displayedBids" :key="'b'+level.price" class="level">
            <span class="depth-bar" :style="{ width: barWidth(level.total) }"></span>
            <b class="price">{{ fmt(level.price) }}</b><span>{{ fmtQty(level.quantity) }}</span><span>{{ fmtQty(level.total) }}</span>
          </div>
        </div>
        <footer class="book-foot"><span>خرید {{ book.bids.length }} سطح</span><span>فروش {{ book.asks.length }} سطح</span></footer>
      </template>
      <div v-if="error" class="book-error">{{ error }}</div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useMarketStore } from '../stores/market_store'

interface Level { price: number; quantity: number; total: number }
interface OrderBook { bids: [number, number][]; asks: [number, number][]; timestamp?: string }
type Status = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'

const market = useMarketStore()
const expanded = ref(true)
const rowCount = ref(15)
const status = ref<Status>('disconnected')
const book = ref<OrderBook | null>(null)
const error = ref('')
let socket: WebSocket | null = null
let generation = 0
const base = computed(() => market.symbol.split('/')[0] || '')
const quote = computed(() => market.symbol.split('/')[1] || '')

function connect(): void {
  const current = ++generation
  socket?.close()
  socket = null
  book.value = null
  error.value = ''
  status.value = 'connecting'
  const url = new URL('/ws/order-book', window.location.origin)
  url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('exchange', market.exchange)
  url.searchParams.set('symbol', market.symbol.replace('/', '_').toLowerCase())
  const ws = new WebSocket(url.toString())
  socket = ws
  ws.onmessage = event => {
    if (current !== generation) return
    try {
      const message = JSON.parse(String(event.data))
      if (message.type === 'status') {
        status.value = message.status as Status
      } else if (message.type === 'order_book') {
        if (normalizeSymbol(message.symbol) !== normalizeSymbol(market.symbol)) return
        const bids = validateLevels(message.bids)
        const asks = validateLevels(message.asks)
        if (bids.length && asks.length) {
          book.value = { bids, asks, timestamp: message.timestamp }
          status.value = 'connected'
          error.value = ''
        }
      } else if (message.type === 'error') {
        error.value = String(message.message || 'خطا در دریافت دفتر سفارشات')
      }
    } catch {
      error.value = 'پیام نامعتبر از سرور دریافت شد'
    }
  }
  ws.onclose = () => {
    if (current === generation) status.value = 'disconnected'
  }
  ws.onerror = () => {
    if (current === generation) error.value = 'ارتباط با سرور برقرار نشد'
  }
}

function normalizeSymbol(value: unknown): string {
  return String(value ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase()
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === 'number' || typeof value === 'string') return Number(value)
  if (value && typeof value === 'object' && 'parsedValue' in value) {
    return Number((value as { parsedValue: unknown }).parsedValue)
  }
  return Number.NaN
}

function validateLevels(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap(item => {
    if (!Array.isArray(item) || item.length < 2) return []
    const price = toFiniteNumber(item[0])
    const quantity = toFiniteNumber(item[1])
    return Number.isFinite(price) && price > 0 && Number.isFinite(quantity) && quantity > 0
      ? [[price, quantity] as [number, number]] : []
  })
}
function withTotals(levels: [number, number][]): Level[] {
  let total = 0
  return levels.map(([price, quantity]) => {
    total += quantity
    return { price, quantity, total }
  })
}
const bids = computed(() => withTotals(book.value?.bids ?? []))
const asks = computed(() => withTotals(book.value?.asks ?? []))
const displayedBids = computed(() => bids.value.slice(0, rowCount.value))
const displayedAsks = computed(() => asks.value.slice(0, rowCount.value).reverse())
const maxTotal = computed(() => Math.max(1, bids.value[rowCount.value - 1]?.total ?? 0, asks.value[rowCount.value - 1]?.total ?? 0))
function barWidth(total: number): string { return Math.min(100, total / maxTotal.value * 100) + '%' }
const bestBid = computed(() => book.value?.bids[0]?.[0] ?? 0)
const bestAsk = computed(() => book.value?.asks[0]?.[0] ?? 0)
const spread = computed(() => bestAsk.value && bestBid.value ? bestAsk.value - bestBid.value : 0)
const midPrice = computed(() => bestAsk.value && bestBid.value ? (bestAsk.value + bestBid.value) / 2 : 0)
const spreadPercent = computed(() => midPrice.value ? (spread.value / midPrice.value * 100).toFixed(3) + '%' : '—')
const statusText = computed(() => ({ connected: 'متصل', connecting: 'در حال اتصال', reconnecting: 'اتصال مجدد', disconnected: 'قطع' }[status.value]))
function fmt(value: number): string { return value ? value.toLocaleString('en-US', { maximumFractionDigits: 8 }) : '—' }
function fmtQty(value: number): string { return value.toLocaleString('en-US', { maximumFractionDigits: 6 }) }

watch(() => [market.exchange, market.symbol], connect, { immediate: true })
onBeforeUnmount(() => {
  generation += 1
  socket?.close(1000, 'Order book panel closed')
  socket = null
})
</script>

<style scoped>
.order-book { flex: none; border-top: 1px solid var(--tv-border-color); color: var(--tv-text-primary); background: var(--tv-bg-secondary); }
.book-head,.book-tools,.book-title,.book-foot { display:flex; align-items:center; }
.book-head { min-height:40px; justify-content:space-between; padding:0 12px; }
.book-title { gap:7px; font-size:12px; }
.book-title strong { font-weight:650; }
.chevron { color:var(--tv-text-secondary); }
.market-tag { padding:2px 5px; border-radius:3px; background:#263b35; color:#67d6a3; font-size:9px; }
.book-tools { gap:9px; }
.book-tools select { background:var(--tv-bg-primary); color:var(--tv-text-secondary); border:1px solid var(--tv-border-color); border-radius:3px; padding:2px 4px; font-size:10px; }
.connection { font-size:10px; color:#77808e; }
.connection.connected { color:#36c98f; }
.connection.connecting,.connection.reconnecting { color:#e4b45c; }
.book-body { padding:0 9px 8px; }
.book-columns,.level { display:grid; grid-template-columns:1.25fr 1fr 1fr; gap:5px; align-items:center; }
.book-columns { padding:5px 4px; color:var(--tv-text-secondary); font-size:9px; border-bottom:1px solid var(--tv-hairline); }
.book-columns span:not(:first-child),.level span:not(.depth-bar) { text-align:left; }
.levels { display:flex; flex-direction:column; }
.level { position:relative; min-height:22px; padding:0 4px; font-size:10px; font-variant-numeric:tabular-nums; overflow:hidden; }
.depth-bar { position:absolute; top:1px; bottom:1px; right:0; opacity:.16; pointer-events:none; }
.asks .depth-bar { background:#f05b70; }
.bids .depth-bar { background:#16b889; }
.level > :not(.depth-bar) { position:relative; z-index:1; }
.price { font-weight:600; text-align:right; }
.asks .price { color:#f07887; }
.bids .price { color:#24c69a; }
.mid-price { display:flex; align-items:baseline; justify-content:space-between; padding:7px 4px; border-block:1px solid var(--tv-border-color); }
.mid-price strong { font-size:15px; font-variant-numeric:tabular-nums; }
.mid-price small { color:var(--tv-text-secondary); font-size:9px; }
.book-foot { justify-content:space-between; padding:6px 3px 0; color:var(--tv-text-secondary); font-size:9px; }
.book-state,.book-error { padding:14px 4px; text-align:center; color:var(--tv-text-secondary); font-size:11px; }
.book-error { color:#e87985; }
</style>
