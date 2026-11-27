<template>
  <Teleport to="body">
    <div v-if="open" class="overlay" @click.self="close">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <div class="search-wrap">
            <span class="icon">🔍</span>
            <input ref="inputEl" v-model="query" class="search-input" placeholder="جستجوی نماد…"
                   @keydown.down.prevent="move(1)" @keydown.up.prevent="move(-1)"
                   @keydown.enter.prevent="choose()" @keydown.esc="close"/>
          </div>
          <button class="close-btn" @click="close">✕</button>
        </div>
        <div class="modal-body">
          <div v-if="market.symbolsLoading" class="state">در حال بارگذاری…</div>
          <div v-else-if="market.symbolsError" class="state error">{{ market.symbolsError }}</div>
          <template v-else>
            <div v-for="(s, i) in filtered" :key="s" class="row" :class="{ active: i === index }"
                 @mouseenter="index = i" @click="choose(s)">
              <span class="sym">{{ s }}</span>
              <span class="meta"><span class="tag">Crypto</span><span class="ex">{{ market.exchange }}</span></span>
            </div>
            <div v-if="filtered.length === 0" class="state">نمادی یافت نشد</div>
          </template>
        </div>
        <div class="modal-footer">{{ filtered.length }} نماد</div>
      </div>

    </div>
  </Teleport>
</template>

<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue'
import {useMarketStore} from '../stores/market_store'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'update:open', v: boolean): void; (e: 'select', s: string): void }>()
const market = useMarketStore()
const query = ref('')
const index = ref(0)
const inputEl = ref<HTMLInputElement | null>(null)

const filtered = computed(() => {
  const q = query.value.trim().toUpperCase()
  const list = market.symbols ?? []
  return q ? list.filter((s: string) => s.includes(q)) : list
})

watch(() => props.open, async (v) => {
  if (v) {
    query.value = '';
    index.value = 0
    if (!market.symbols?.length) await market.loadSymbols()
    await nextTick();
    inputEl.value?.focus()
  }
})
watch(filtered, () => {
  index.value = 0
})

function move(d: number) {
  index.value = Math.min(filtered.value.length - 1, Math.max(0, index.value + d))
}

function close() {
  emit('update:open', false)
}

function choose(s?: string) {
  const pick = s ?? filtered.value[index.value]
  if (pick) {
    emit('select', pick);
    close()
  }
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
  font-size: 15px;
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
  justify-content: space-between;
  align-items: center;
  padding: 10px 16px;
  cursor: pointer;
}

.row.active {
  background: var(--tv-bg-hover);
}

.sym {
  font-weight: 600;
  font-size: 14px;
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
  padding: 1px 6px;
  border-radius: 3px;
}

.ex {
  font-size: 11px;
  color: var(--tv-text-secondary);
  text-transform: uppercase;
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
  padding: 8px 16px;
  border-top: 1px solid var(--tv-border-color);
  font-size: 11px;
  color: var(--tv-text-secondary);
}
</style>