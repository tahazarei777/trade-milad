<template>
  <div class="right-sidebar">
    <div class="sidebar-header">
      <span class="title">واچ‌لیست</span>
      <button class="icon-btn" title="افزودن نماد" @click="$emit('add')">＋</button>
    </div>
    <div class="search-box">
      <input v-model="query" class="tv-input" placeholder="جستجو…" />
    </div>
    <div class="sidebar-content">
      <div v-if="market.symbolsLoading" class="hint">در حال بارگذاری…</div>
      <div v-else-if="market.symbolsError" class="hint error">{{ market.symbolsError }}</div>
      <template v-else>
        <div
          v-for="s in filtered"
          :key="s"
          class="watchlist-item"
          :class="{ active: s === market.symbol }"
          @click="market.symbol = s"
        >
          <span class="symbol">{{ s }}</span>
          <span class="exchange-badge">{{ market.exchange }}</span>
        </div>
        <div v-if="filtered.length === 0" class="hint">نمادی یافت نشد</div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useMarketStore } from '../stores/market_store'

const market = useMarketStore()
const query = ref('')
defineEmits<{ (e: 'add'): void }>()

const filtered = computed(() => {
  const q = query.value.trim().toUpperCase()
  const list = market.symbols ?? []
  return q ? list.filter((s: string) => s.includes(q)) : list
})

onMounted(() => { if (!market.symbols?.length) market.loadSymbols() })
</script>

<style scoped>
.right-sidebar { width: 260px; background: var(--tv-bg-secondary); border-left: 1px solid var(--tv-border-color); display: flex; flex-direction: column; flex-shrink: 0; }
.sidebar-header { display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; border-bottom: 1px solid var(--tv-border-color); }
.title { font-weight: 600; font-size: 14px; }
.icon-btn { background: transparent; border: none; color: var(--tv-text-secondary); font-size: 18px; cursor: pointer; border-radius: 4px; width: 28px; height: 28px; }
.icon-btn:hover { background: var(--tv-bg-hover); color: var(--tv-text-primary); }
.search-box { padding: 8px 12px; border-bottom: 1px solid var(--tv-border-color); }
.tv-input { width: 100%; background: var(--tv-bg-primary); border: 1px solid var(--tv-border-color); color: var(--tv-text-primary); padding: 6px 10px; border-radius: 4px; font-size: 13px; outline: none; }
.tv-input:focus { border-color: var(--tv-accent); }
.sidebar-content { flex: 1; overflow-y: auto; }
.watchlist-item { display: flex; justify-content: space-between; align-items: center; padding: 9px 14px; cursor: pointer; border-bottom: 1px solid rgba(42,46,57,.4); }
.watchlist-item:hover { background: var(--tv-bg-hover); }
.watchlist-item.active { background: rgba(41,98,255,.12); }
.symbol { font-weight: 600; font-size: 13px; }
.exchange-badge { font-size: 10px; color: var(--tv-text-secondary); text-transform: uppercase; }
.hint { padding: 16px; font-size: 12px; color: var(--tv-text-secondary); text-align: center; }
.hint.error { color: var(--tv-down-color); }
</style>