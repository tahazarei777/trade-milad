
<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="overlay"
      @click.self="close"
    >
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-label="جست‌وجوی نماد بازار"
      >
        <div class="modal-header">
          <div class="search-wrap">
            <span class="icon">🔍</span>

            <input
              ref="inputEl"
              v-model="query"
              class="search-input"
              placeholder="جست‌وجوی نماد..."
              autocomplete="off"
              @keydown.down.prevent="move(1)"
              @keydown.up.prevent="move(-1)"
              @keydown.enter.prevent="choose()"
              @keydown.esc="close"
            />
          </div>

          <button
            class="close-btn"
            type="button"
            title="بستن"
            @click="close"
          >
            ✕
          </button>
        </div>

        <div class="modal-body">
          <div v-if="market.symbolsLoading" class="state">
            در حال بارگذاری نمادها...
          </div>

          <div
            v-else-if="market.symbolsError"
            class="state error"
          >
            {{ market.symbolsError }}
          </div>

          <template v-else>
            <div
              v-for="(symbol, i) in filtered"
              :key="symbol"
              class="row"
              :class="{ active: i === index }"
              @mouseenter="index = i"
            >
              <button
                class="row-select"
                type="button"
                @click="choose(symbol)"
              >
                <span class="sym">{{ symbol }}</span>

                <span class="meta">
                  <span class="tag">Crypto</span>
                  <span class="ex">{{ market.exchange }}</span>
                </span>
              </button>

              <button
                class="watchlist-add"
                type="button"
                :class="{
                  added: watchlist.hasSymbol(symbol),
                }"
                :disabled="watchlist.hasSymbol(symbol)"
                :title="
                  watchlist.hasSymbol(symbol)
                    ? 'قبلاً اضافه شده'
                    : 'افزودن به واچ‌لیست'
                "
                :aria-label="
                  watchlist.hasSymbol(symbol)
                    ? `${symbol} در واچ‌لیست است`
                    : `افزودن ${symbol} به واچ‌لیست`
                "
                @click.stop="addToWatchlist(symbol)"
              >
                {{ watchlist.hasSymbol(symbol) ? '✓' : '+' }}
              </button>
            </div>

            <div
              v-if="filtered.length === 0"
              class="state"
            >
              نمادی پیدا نشد.
            </div>
          </template>
        </div>

        <div class="modal-footer">
          <span>{{ filtered.length }} نماد</span>

          <span class="saved-count">
            {{ watchlist.count }} نماد در واچ‌لیست
          </span>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import {
  computed,
  nextTick,
  ref,
  watch,
} from 'vue'

import { useMarketStore } from '../stores/market_store'
import { useWatchlistStore } from '../stores/watchlist_store'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'select', symbol: string): void
}>()

const market = useMarketStore()
const watchlist = useWatchlistStore()

const query = ref('')
const index = ref(0)

const inputEl = ref<HTMLInputElement | null>(null)

const filtered = computed(() => {
  const q = query.value.trim().toUpperCase()
  const list = market.symbols ?? []

  return q
    ? list.filter(symbol => symbol.includes(q))
    : list
})

watch(
  () => props.open,
  async isOpen => {
    if (!isOpen) return

    query.value = ''
    index.value = 0

    if (!market.symbols.length) {
      await market.loadSymbols()
    }

    await nextTick()

    inputEl.value?.focus()
  },
)

watch(filtered, () => {
  index.value = 0
})

function move(direction: number): void {
  if (filtered.value.length === 0) {
    index.value = 0
    return
  }

  index.value = Math.min(
    filtered.value.length - 1,
    Math.max(0, index.value + direction),
  )
}

function close(): void {
  emit('update:open', false)
}

function choose(symbol?: string): void {
  const selected = symbol ?? filtered.value[index.value]

  if (!selected) return

  emit('select', selected)
  close()
}

function addToWatchlist(symbol: string): void {
  const added = watchlist.addSymbol(symbol)

  if (!added) return

  window.dispatchEvent(
    new CustomEvent('trade:watchlist-symbol-added', {
      detail: { symbol },
    }),
  )
}
</script>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;

  background: rgba(0, 0, 0, .6);

  display: flex;
  align-items: flex-start;
  justify-content: center;

  padding-top: 8vh;
  z-index: 1000;
}

.modal {
  width: 680px;
  max-width: 92vw;
  height: 70vh;

  background: var(--tv-bg-secondary);
  border: 1px solid var(--tv-border-color);
  border-radius: 8px;

  display: flex;
  flex-direction: column;
  overflow: hidden;

  box-shadow: 0 12px 40px rgba(0, 0, 0, .5);
}

.modal-header {
  display: flex;
  align-items: center;
  gap: 10px;

  padding: 14px 16px;
  border-bottom: 1px solid var(--tv-border-color);
}

.search-wrap {
  flex: 1;

  display: flex;
  align-items: center;
  gap: 8px;

  background: var(--tv-bg-primary);
  border: 1px solid var(--tv-border-color);
  border-radius: 6px;

  padding: 8px 12px;
}

.search-wrap:focus-within {
  border-color: var(--tv-accent);
}

.icon {
  color: var(--tv-text-secondary);
}

.search-input {
  flex: 1;

  background: transparent;
  border: none;
  outline: none;

  color: var(--tv-text-primary);
  font-size: 14px;
}

.search-input::placeholder {
  color: var(--tv-text-secondary);
}

.close-btn {
  background: transparent;
  border: none;

  color: var(--tv-text-secondary);
  font-size: 16px;

  cursor: pointer;

  width: 30px;
  height: 30px;
  border-radius: 4px;
}

.close-btn:hover {
  background: var(--tv-bg-hover);
  color: var(--tv-text-primary);
}

.modal-body {
  flex: 1;
  overflow-y: auto;
}

.row {
  display: flex;
  align-items: center;
  gap: 10px;

  padding: 4px 12px;

  border-bottom: 1px solid rgba(42, 46, 57, .35);
}

.row:hover,
.row.active {
  background: var(--tv-bg-hover);
}

.row-select {
  flex: 1;
  min-width: 0;

  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;

  padding: 9px 4px;

  border: none;
  background: transparent;
  color: var(--tv-text-primary);

  cursor: pointer;
  text-align: left;
}

.sym {
  font-weight: 600;
  font-size: 13px;
}

.meta {
  display: flex;
  align-items: center;
  gap: 10px;
}

.tag {
  font-size: 10px;
  color: var(--tv-text-secondary);

  border: 1px solid var(--tv-border-color);
  padding: 2px 6px;
  border-radius: 3px;
}

.ex {
  font-size: 11px;
  color: var(--tv-text-secondary);
  text-transform: uppercase;
}

.watchlist-add {
  width: 29px;
  min-width: 29px;
  height: 29px;

  display: flex;
  align-items: center;
  justify-content: center;

  border: 1px solid var(--tv-border-color);
  border-radius: 5px;

  background: transparent;
  color: var(--tv-text-secondary);

  font-size: 19px;
  cursor: pointer;

  transition: .15s ease;
}

.watchlist-add:hover:not(:disabled) {
  background: rgba(100, 255, 218, .12);
  border-color: var(--tv-accent);
  color: var(--tv-accent);
}

.watchlist-add.added {
  border-color: transparent;
  color: var(--tv-accent);
  cursor: default;
}

.watchlist-add:disabled {
  opacity: 1;
}

.state {
  padding: 24px;

  text-align: center;
  color: var(--tv-text-secondary);
  font-size: 13px;
}

.state.error {
  color: var(--tv-down-color);
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  padding: 9px 16px;
  border-top: 1px solid var(--tv-border-color);

  font-size: 11px;
  color: var(--tv-text-secondary);
}

.saved-count {
  color: var(--tv-accent);
}
</style>
