
<template>
  <aside class="right-sidebar">
    <header class="sidebar-header">
      <div class="header-title">
        <span class="title">واچ‌لیست</span>
        <span class="symbol-count">{{ watchlist.count }}</span>
      </div>

      <button
        class="icon-btn"
        type="button"
        title="افزودن نماد"
        aria-label="باز کردن جست‌وجوی نمادها"
        @click="openSymbolSearch"
      >
        ＋
      </button>
    </header>

    <div class="search-box">
      <input
        v-model="query"
        class="tv-input"
        type="search"
        placeholder="جستجو در واچ‌لیست..."
      />
    </div>

    <div class="sidebar-content">
      <div
        v-if="watchlist.symbols.length === 0"
        class="empty-state"
      >
        <div class="empty-icon">☆</div>

        <strong>واچ‌لیست خالی است</strong>

        <p>
          برای افزودن نماد، روی دکمه + کنار آن در پنجره
          جست‌وجوی نمادها کلیک کن.
        </p>

        <button
          class="empty-add-btn"
          type="button"
          @click="openSymbolSearch"
        >
          ＋ افزودن نماد
        </button>
      </div>

      <div
        v-else-if="filteredSymbols.length === 0"
        class="hint"
      >
        نمادی با این عبارت پیدا نشد.
      </div>

      <div
        v-for="symbol in filteredSymbols"
        :key="symbol"
        class="watchlist-item"
        :class="{ active: symbol === market.symbol }"
      >
        <button
          type="button"
          class="symbol-select"
          :title="`انتخاب ${symbol}`"
          @click="selectSymbol(symbol)"
        >
          <span class="symbol">{{ symbol }}</span>

          <span class="exchange-badge">
            {{ market.exchange }}
          </span>
        </button>

        <button
          class="remove-btn"
          type="button"
          :title="`حذف ${symbol} از واچ‌لیست`"
          :aria-label="`حذف ${symbol}`"
          @click="removeSymbol(symbol)"
        >
          ×
        </button>
      </div>
    </div>

    <footer
      v-if="watchlist.symbols.length > 0"
      class="sidebar-footer"
    >
      <span>{{ watchlist.count }} نماد ذخیره‌شده</span>

      <button
        type="button"
        class="clear-btn"
        @click="clearWatchlist"
      >
        حذف همه
      </button>
    </footer>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'

import { useMarketStore } from '../stores/market_store'
import { useWatchlistStore } from '../stores/watchlist_store'

const market = useMarketStore()
const watchlist = useWatchlistStore()

const query = ref('')

const filteredSymbols = computed(() => {
  const search = query.value.trim().toUpperCase()

  if (!search) {
    return watchlist.symbols
  }

  return watchlist.symbols.filter(symbol =>
    symbol.includes(search),
  )
})

function openSymbolSearch(): void {
  window.dispatchEvent(
    new CustomEvent('trade:open-symbol-search'),
  )
}

function selectSymbol(symbol: string): void {
  market.symbol = symbol
  query.value = ''

  // Ensure market data and live connection use the selected symbol.
  // The existing market watcher in the chart view handles loading.
}

function removeSymbol(symbol: string): void {
  watchlist.removeSymbol(symbol)
}

function clearWatchlist(): void {
  const confirmed = window.confirm(
    'آیا از حذف تمام نمادهای واچ‌لیست مطمئن هستید؟',
  )

  if (confirmed) {
    watchlist.clearWatchlist()
  }
}
</script>

<style scoped>
.right-sidebar {
  width: 260px;
  min-width: 260px;
  background: var(--tv-bg-secondary);
  border-left: 1px solid var(--tv-border-color);

  display: flex;
  flex-direction: column;

  flex-shrink: 0;
  min-height: 0;
}

.sidebar-header {
  min-height: 46px;
  display: flex;
  align-items: center;
  justify-content: space-between;

  padding: 8px 14px;
  border-bottom: 1px solid var(--tv-border-color);
}

.header-title {
  display: flex;
  align-items: center;
  gap: 9px;
}

.title {
  font-weight: 600;
  font-size: 14px;
  color: var(--tv-text-primary);
}

.symbol-count {
  min-width: 20px;
  height: 20px;
  padding: 0 5px;

  display: flex;
  align-items: center;
  justify-content: center;

  border-radius: 10px;
  background: var(--tv-bg-hover);
  color: var(--tv-text-secondary);
  font-size: 10px;
}

.icon-btn {
  background: transparent;
  border: none;
  color: var(--tv-text-secondary);

  font-size: 19px;
  cursor: pointer;

  border-radius: 5px;
  width: 30px;
  height: 30px;
}

.icon-btn:hover {
  background: var(--tv-bg-hover);
  color: var(--tv-accent);
}

.search-box {
  padding: 9px 12px;
  border-bottom: 1px solid var(--tv-border-color);
}

.tv-input {
  width: 100%;
  box-sizing: border-box;

  background: var(--tv-bg-primary);
  border: 1px solid var(--tv-border-color);
  color: var(--tv-text-primary);

  padding: 7px 10px;
  border-radius: 5px;
  font-size: 12px;
  outline: none;
}

.tv-input:focus {
  border-color: var(--tv-accent);
}

.sidebar-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.watchlist-item {
  display: flex;
  align-items: center;
  gap: 5px;

  padding: 4px 9px 4px 12px;
  border-bottom: 1px solid rgba(42, 46, 57, .4);
}

.watchlist-item:hover {
  background: var(--tv-bg-hover);
}

.watchlist-item.active {
  background: rgba(41, 98, 255, .12);
}

.symbol-select {
  flex: 1;
  min-width: 0;

  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  border: 0;
  background: transparent;
  color: var(--tv-text-primary);

  padding: 7px 3px;
  cursor: pointer;
  text-align: left;
}

.symbol {
  font-weight: 600;
  font-size: 12px;
}

.exchange-badge {
  font-size: 9px;
  color: var(--tv-text-secondary);
  text-transform: uppercase;
}

.remove-btn {
  width: 25px;
  height: 25px;

  border: 0;
  border-radius: 4px;
  background: transparent;

  color: var(--tv-text-secondary);
  font-size: 19px;
  cursor: pointer;
}

.remove-btn:hover {
  background: rgba(242, 54, 69, .12);
  color: var(--tv-down-color);
}

.empty-state {
  min-height: 270px;
  padding: 25px 18px;

  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;

  text-align: center;
}

.empty-icon {
  color: var(--tv-accent);
  font-size: 42px;
  margin-bottom: 12px;
}

.empty-state strong {
  color: var(--tv-text-primary);
  font-size: 13px;
}

.empty-state p {
  max-width: 210px;
  color: var(--tv-text-secondary);
  font-size: 11px;
  line-height: 1.9;
  margin: 10px 0 15px;
}

.empty-add-btn {
  border: 1px solid var(--tv-border-color);
  border-radius: 5px;
  background: var(--tv-bg-primary);
  color: var(--tv-accent);

  padding: 7px 13px;
  font-size: 11px;
  cursor: pointer;
}

.empty-add-btn:hover {
  background: var(--tv-bg-hover);
}

.hint {
  padding: 16px;
  font-size: 12px;
  color: var(--tv-text-secondary);
  text-align: center;
}

.sidebar-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;

  padding: 10px 13px;
  border-top: 1px solid var(--tv-border-color);

  font-size: 10px;
  color: var(--tv-text-secondary);
}

.clear-btn {
  border: 0;
  background: transparent;
  color: var(--tv-down-color);
  font-size: 10px;
  cursor: pointer;
}

@media (max-width: 720px) {
  .right-sidebar {
    width: 210px;
    min-width: 210px;
  }
}
</style>
