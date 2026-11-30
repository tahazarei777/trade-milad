<template>
  <Teleport to="body">
    <dialog ref="dialog" class="modal" aria-labelledby="search-title"
      @cancel.prevent="close" @click="backdrop">
      <div class="modal-inner">
        <header class="modal-head" dir="rtl">
          <h2 id="search-title">جست‌وجوی نماد</h2>
          <button type="button" class="icon-btn" aria-label="بستن جستجو" @click="close"><UiIcon name="close" /></button>
        </header>
        <div class="search-wrap" dir="rtl">
          <UiIcon name="search" /><input ref="inputEl" v-model="query" type="search" autocomplete="off"
            dir="auto" aria-label="نام یا نماد دارایی" placeholder="نام یا نماد دارایی را وارد کنید…"
            @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)" @keydown.enter.prevent="choose()" />
          <kbd>Esc</kbd>
        </div>
        <div class="filters" dir="rtl">
          <button type="button" :class="{ current: !saved }" :aria-pressed="!saved" @click="saved = false">همه نمادها</button>
          <button type="button" :class="{ current: saved }" :aria-pressed="saved" @click="saved = true"><UiIcon name="bookmark" :size="13" />واچ‌لیست</button>
        </div>
        <div class="list-labels"><span>نماد معاملاتی</span><span>صرافی</span></div>
        <div ref="listEl" class="results">
          <div v-if="!saved && market.symbolsLoading && !market.symbols.length" class="state" role="status">در حال بارگذاری نمادها…</div>
          <div v-else-if="!saved && market.symbolsError && !market.symbols.length" class="state" role="alert" dir="rtl">
            <span>فهرست نمادها دریافت نشد.</span><button type="button" :title="market.symbolsError" @click="market.loadSymbols">تلاش مجدد</button>
          </div>
          <template v-else>
            <div v-for="(symbol, i) in filtered.slice(0, limit)" :key="symbol" class="result"
              :class="{ active: index === i }" @pointermove="index = i" @focusin="index = i">
              <button type="button" class="pick" @click="choose(symbol)">
                <AssetIcon :ticker="baseOf(symbol)" />
                <span class="pair"><strong>{{ symbol }}</strong><small>{{ assetInfo(baseOf(symbol)).name }}</small></span>
                <span class="exchange">{{ market.exchange.toUpperCase() }}</span>
              </button>
              <button class="icon-btn add" type="button" :disabled="watchlist.hasSymbol(symbol)"
                :class="{ added: watchlist.hasSymbol(symbol) }"
                :aria-label="(watchlist.hasSymbol(symbol) ? 'ذخیره شده ' : 'افزودن به واچ‌لیست ') + symbol"
                :title="watchlist.hasSymbol(symbol) ? 'در واچ‌لیست' : 'افزودن به واچ‌لیست'"
                @click="addToWatchlist(symbol)">
                <UiIcon :name="watchlist.hasSymbol(symbol) ? 'check' : 'plus'" :size="16" />
              </button>
            </div>
            <button v-if="filtered.length > limit" type="button" class="more" @click="limit += 60">نمایش بیشتر</button>
            <div v-if="!filtered.length" class="state" dir="rtl">{{ saved && !watchlist.count ? 'واچ‌لیست شما خالی است.' : 'نمادی پیدا نشد.' }}</div>
          </template>
        </div>
        <footer dir="rtl"><span>{{ filtered.length }} نماد</span><span class="keyboard-hint"><kbd>↑</kbd><kbd>↓</kbd> جابه‌جایی <kbd>Enter</kbd> انتخاب</span></footer>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useMarketStore } from '../stores/market_store'
import { useWatchlistStore } from '../stores/watchlist_store'
import { assetInfo } from '../market_display'
import AssetIcon from './AssetIcon.vue'
import UiIcon from './UiIcon.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean], select: [symbol: string] }>()
const market = useMarketStore()
const watchlist = useWatchlistStore()
const query = ref('')
const index = ref(0)
const limit = ref(60)
const saved = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
const dialog = ref<HTMLDialogElement | null>(null)

function baseOf(symbol: string) { return symbol.split('/')[0] }
const filtered = computed(() => {
  const q = query.value.trim().toUpperCase().replace(/[/_\s-]/g, '')
  const list = saved.value ? watchlist.symbols : market.symbols
  return q ? list.filter(symbol => symbol.replace('/', '').includes(q) || assetInfo(baseOf(symbol)).name.toUpperCase().includes(q)) : list
})
watch(() => props.open, async open => {
  if (!open) { dialog.value?.close(); return }
  query.value = ''
  saved.value = false
  index.value = 0
  limit.value = 60
  dialog.value?.showModal()
  await nextTick()
  listEl.value?.scrollTo(0, 0)
  inputEl.value?.focus()
  if (!market.symbols.length && !market.symbolsLoading) void market.loadSymbols()
})
watch(filtered, () => { index.value = 0; limit.value = 60; listEl.value?.scrollTo(0, 0) })

async function move(direction: number) {
  index.value = Math.max(0, Math.min(filtered.value.length - 1, index.value + direction))
  limit.value = Math.max(limit.value, index.value + 1)
  await nextTick()
  listEl.value?.querySelector('.result.active')?.scrollIntoView({ block: 'nearest' })
}
function close() { emit('update:open', false) }
function backdrop(event: MouseEvent) {
  if (event.target === dialog.value) close()
}
function choose(symbol = filtered.value[index.value]) {
  if (!symbol) return
  emit('select', symbol)
  close()
}
async function addToWatchlist(symbol: string) {
  if (await watchlist.addSymbol(symbol)) window.dispatchEvent(new CustomEvent('trade:watchlist-symbol-added', { detail: { symbol } }))
}
</script>

<style scoped>
.modal { width: min(530px, calc(100vw - 24px)); max-height: 88dvh; padding: 0; margin: auto; color: var(--tv-text-primary); background: var(--tv-bg-secondary); border: 1px solid #364053; border-radius: 12px; box-shadow: 0 18px 70px #05070c88; }
.modal::backdrop { background: #080b13b8; }
.modal-inner { display: flex; flex-direction: column; height: min(560px, 82dvh); }
.modal-head, .search-wrap, .filters, .list-labels, .result, .pick, footer, .keyboard-hint { display: flex; align-items: center; }
.modal-head { justify-content: space-between; padding: 15px 18px 10px; }
h2 { font-size: 19px; margin: 0; font-weight: 650; }
.search-wrap { border: 1px solid #3b465b; border-radius: 6px; gap: 9px; padding: 0 10px; margin: 0 18px; height: 39px; flex: none; color: var(--tv-text-secondary); background: var(--tv-bg-primary); }
.search-wrap:focus-within { border-color: var(--tv-accent); }
.search-wrap input { background: transparent; color: var(--tv-text-primary); border: 0; outline: 0; height: 100%; min-width: 0; flex: 1; font-size: 13px; }
kbd { display: inline-grid; place-items: center; min-width: 16px; padding: 0 3px; line-height: 17px; border: 1px solid var(--tv-border-color); border-radius: 3px; font-size: 10px; color: var(--tv-text-secondary); }
.filters { gap: 6px; padding: 12px 18px; }
.filters button { display: flex; align-items: center; gap: 5px; border-radius: 5px; padding: 4px 9px; color: var(--tv-text-secondary); font-size: 12px; }
.filters .current { color: #a7bfff; background: var(--tv-selected); }
.list-labels { justify-content: space-between; padding: 5px 60px 5px 18px; border-block: 1px solid var(--tv-border-color); color: var(--tv-text-secondary); font-size: 10px; }
.results { flex: 1; min-height: 0; overflow: auto; }
.result { padding: 1px 15px; gap: 10px; border-bottom: 1px solid var(--tv-hairline); }
.result.active { background: var(--tv-bg-hover); }
.pick { flex: 1; min-width: 0; gap: 9px; text-align: left; padding: 6px 0; }
.pair { display: flex; flex-direction: column; }
.pair strong { font-size: 13px; }
.pair small, .exchange { font-size: 10px; color: var(--tv-text-secondary); }
.exchange { margin-left: auto; font-weight: 500; }
.add { width: 26px; height: 26px; }
.add.added { color: var(--tv-accent); }
.state { display: grid; place-content: center; justify-items: center; gap: 8px; padding: 30px 12px; color: var(--tv-text-secondary); font-size: 13px; }
.more, .state button { color: var(--tv-accent); padding: 6px; font-size: 12px; }
.more { display: block; margin: 6px auto; }
footer { justify-content: space-between; gap: 10px; padding: 10px 18px; border-top: 1px solid var(--tv-border-color); font-size: 11px; color: var(--tv-text-secondary); }
.keyboard-hint { gap: 4px; font-size: 10px; }
</style>
