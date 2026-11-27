<template>
  <div class="left-toolbar">
    <button class="tool-btn" title="نشانگر">🖱️</button>
    <div class="divider"></div>
    <button v-for="t in tools" :key="t.manifest.id" class="tool-btn"
      :class="{ active: activeId === t.manifest.id }" :title="t.manifest.title"
      @click="toggle(t)">
      {{ t.manifest.icon || '🧩' }}
    </button>
    <div class="spacer"></div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import axios from 'axios'
import { tools, loadPlugins, type LoadedTool } from '../plugins/plugin_loader'
import { useChartContextStore } from '../stores/chart_context_store'
import { useMarketStore } from '../stores/market_store'

const ctxStore = useChartContextStore()
const market = useMarketStore()
const activeId = ref<string | null>(null)
let activeTool: LoadedTool | null = null
let activeCtx: any = null

onMounted(() => { loadPlugins() })

function buildCtx(id: string) {
  return {
    chart: ctxStore.chart, series: ctxStore.series, container: ctxStore.container,
    market: { exchange: market.exchange, symbol: market.symbol, timeframe: market.timeframe },
    http: axios.create({ baseURL: `/api/plugins/${id}` }),
    requestUpdate: () => ctxStore.chart?.timeScale().applyOptions({}),
  }
}

async function toggle(t: LoadedTool) {
  if (activeTool) { await activeTool.module.deactivate?.(activeCtx); activeTool = null; activeId.value = null }
  if (activeId.value === t.manifest.id) return
  if (!ctxStore.chart) return
  activeCtx = buildCtx(t.manifest.id)
  await t.module.activate(activeCtx)
  activeTool = t; activeId.value = t.manifest.id
}
</script>

<style scoped>
.left-toolbar { width: 50px; background: var(--tv-bg-secondary); border-right: 1px solid var(--tv-border-color); display: flex; flex-direction: column; align-items: center; padding-top: 8px; gap: 4px; flex-shrink: 0; }
.tool-btn { width: 36px; height: 36px; background: transparent; border: none; border-radius: 4px; color: var(--tv-text-secondary); cursor: pointer; font-size: 18px; display: flex; align-items: center; justify-content: center; }
.tool-btn:hover { background: var(--tv-bg-hover); color: var(--tv-text-primary); }
.tool-btn.active { background: rgba(41,98,255,.15); color: var(--tv-accent); }
.divider { width: 28px; height: 1px; background: var(--tv-border-color); margin: 4px 0; }
.spacer { flex: 1; }
</style>