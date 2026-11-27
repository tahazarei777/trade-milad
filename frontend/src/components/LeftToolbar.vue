<template>
  <div class="left-toolbar" aria-label="Plugin toolbar">
    <button class="tool-btn" title="نشانگر" aria-label="Pointer">🖱️</button>
    <div class="divider"></div>

    <button
      v-for="plugin in visiblePlugins"
      :key="plugin.manifest.id"
      class="tool-btn"
      :class="{ active: enabledIds.includes(plugin.manifest.id) }"
      :title="plugin.manifest.description || plugin.manifest.title"
      :aria-label="plugin.manifest.title"
      :aria-pressed="enabledIds.includes(plugin.manifest.id)"
      @click="togglePlugin(plugin)"
    >
      {{ plugin.manifest.icon || '🧩' }}
    </button>

    <div v-if="loading" class="loading-dot" title="در حال بارگذاری پلاگین‌ها">…</div>
    <div class="spacer"></div>
  </div>
</template>

<script setup lang="ts">
import axios from 'axios'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { tools, loadPlugins, type LoadedTool, type PluginContext } from '../plugins/plugin_loader'
import { useChartContextStore } from '../stores/chart_context_store'
import { useMarketStore } from '../stores/market_store'
import type { Candle } from '../types'

const ctxStore = useChartContextStore()
const market = useMarketStore()
const loading = ref(false)
const enabledIds = ref<string[]>([])

interface ActiveInstance {
  plugin: LoadedTool
  context: PluginContext
  disposeContext: () => void
  marketKey: string
}

const activeInstances = new Map<string, ActiveInstance>()
const visiblePlugins = computed(() =>
  tools.value.filter(plugin =>
    plugin.manifest.placement !== 'none' &&
    plugin.manifest.placement !== 'topbar' &&
    plugin.manifest.placement !== 'panel',
  ),
)

let reconciliation = Promise.resolve()
let unmounted = false

function showNotification(
  title: string,
  message: string,
  level: 'info' | 'success' | 'warning' | 'error' = 'info',
): void {
  window.dispatchEvent(new CustomEvent('trade:plugin-notification', {
    detail: { title, message, level },
  }))
}

function buildContext(pluginId: string): { context: PluginContext; dispose: () => void; marketKey: string } {
  const chart = ctxStore.chart
  const series = ctxStore.series
  const container = ctxStore.container

  if (!chart || !series || !container) {
    throw new Error('Chart is not ready yet')
  }

  const marketSnapshot = {
    get exchange() { return market.exchange },
    get symbol() { return market.symbol },
    get timeframe() { return market.timeframe },
    get lastPrice() {
      const candles = market.candles
      return candles.length ? candles[candles.length - 1].close : null
    },
  }
  const marketKey = `${market.exchange}|${market.symbol}|${market.timeframe}`
  const disposers = new Set<() => void>()
  let disposed = false

  const registerDisposer = (callback: () => void): (() => void) => {
    if (disposed) {
      callback()
      return () => undefined
    }

    disposers.add(callback)
    return () => disposers.delete(callback)
  }

  const context: PluginContext = {
    chart,
    series,
    container,
    market: marketSnapshot,
    http: axios.create({
      baseURL: `/api/plugins/${encodeURIComponent(pluginId)}`,
      timeout: 15000,
    }),
    logger: {
      debug: (...args) => console.debug(`[plugin:${pluginId}]`, ...args),
      info: (...args) => console.info(`[plugin:${pluginId}]`, ...args),
      warn: (...args) => console.warn(`[plugin:${pluginId}]`, ...args),
      error: (...args) => console.error(`[plugin:${pluginId}]`, ...args),
    },
    onMarketUpdate(callback) {
      const stop = watch(
        () => {
          const candles = market.candles
          return candles.length ? candles[candles.length - 1] : null
        },
        (candle, previous) => {
          if (!disposed && candle) callback(candle, previous ?? null)
        },
        { flush: 'sync' },
      )
      const unregister = registerDisposer(stop)
      return () => {
        stop()
        unregister()
      }
    },
    onDispose(callback) {
      return registerDisposer(callback)
    },
    notify(title, message, level = 'info') {
      showNotification(title, message, level)
    },
  }

  const dispose = (): void => {
    if (disposed) return
    disposed = true
    for (const callback of Array.from(disposers).reverse()) {
      try {
        callback()
      } catch (error) {
        console.error(`[plugin:${pluginId}] cleanup failed`, error)
      }
    }
    disposers.clear()
  }

  return { context, dispose, marketKey }
}

async function disposePlugin(pluginId: string): Promise<void> {
  const instance = activeInstances.get(pluginId)
  if (!instance) return

  activeInstances.delete(pluginId)
  try {
    await instance.plugin.module.deactivate?.(instance.context)
  } catch (error) {
    console.error(`[plugins] deactivate failed: ${pluginId}`, error)
  } finally {
    instance.disposeContext()
  }
}

async function reconcilePlugins(): Promise<void> {
  const desired = new Set(enabledIds.value)
  const currentChart = ctxStore.chart
  const currentSeries = ctxStore.series
  const currentContainer = ctxStore.container
  const currentMarketKey = `${market.exchange}|${market.symbol}|${market.timeframe}`

  // Dispose instances that are disabled or belong to an old chart/market.
  for (const [pluginId, instance] of activeInstances) {
    const isStale =
      !currentChart ||
      instance.context.chart !== currentChart ||
      instance.context.series !== currentSeries ||
      instance.context.container !== currentContainer ||
      instance.marketKey !== currentMarketKey

    if (!desired.has(pluginId) || isStale) {
      await disposePlugin(pluginId)
    }
  }

  if (!currentChart || !currentSeries || !currentContainer || unmounted) return

  // Re-activate enabled plugins on the newly mounted chart or new market.
  for (const pluginId of enabledIds.value) {
    if (activeInstances.has(pluginId)) continue

    const plugin = tools.value.find(item => item.manifest.id === pluginId)
    if (!plugin) continue

    const built = buildContext(pluginId)
    try {
      await plugin.module.activate(built.context)

      // The chart may have changed while a plugin was initializing.
      const stillCurrent =
        !unmounted &&
        enabledIds.value.includes(pluginId) &&
        ctxStore.chart === built.context.chart &&
        ctxStore.series === built.context.series &&
        ctxStore.container === built.context.container &&
        `${market.exchange}|${market.symbol}|${market.timeframe}` === built.marketKey

      if (!stillCurrent) {
        await plugin.module.deactivate?.(built.context)
        built.dispose()
        continue
      }

      activeInstances.set(pluginId, {
        plugin,
        context: built.context,
        disposeContext: built.dispose,
        marketKey: built.marketKey,
      })
    } catch (error) {
      try {
        await plugin.module.deactivate?.(built.context)
      } catch (cleanupError) {
        console.error(`[plugins] cleanup after failed activation: ${pluginId}`, cleanupError)
      }
      built.dispose()
      enabledIds.value = enabledIds.value.filter(id => id !== pluginId)
      console.error(`[plugins] activate failed: ${pluginId}`, error)
      showNotification('خطای پلاگین', `فعال‌سازی «${plugin.manifest.title}» ناموفق بود.`, 'error')
    }
  }
}

function scheduleReconciliation(): void {
  reconciliation = reconciliation
    .then(reconcilePlugins)
    .catch(error => console.error('[plugins] manager error', error))
}

function togglePlugin(plugin: LoadedTool): void {
  const pluginId = plugin.manifest.id
  if (enabledIds.value.includes(pluginId)) {
    enabledIds.value = enabledIds.value.filter(id => id !== pluginId)
  } else {
    const activationMode = plugin.manifest.activation_mode || 'exclusive'
    if (activationMode === 'exclusive') {
      const exclusiveIds = new Set(
        tools.value
          .filter(item => (item.manifest.activation_mode || 'exclusive') === 'exclusive')
          .map(item => item.manifest.id),
      )
      enabledIds.value = enabledIds.value.filter(id => !exclusiveIds.has(id))
    }
    enabledIds.value = [...enabledIds.value, pluginId]
  }
  scheduleReconciliation()
}

watch(
  () => [
    ctxStore.chart,
    ctxStore.series,
    ctxStore.container,
    market.exchange,
    market.symbol,
    market.timeframe,
    tools.value,
    enabledIds.value,
  ],
  scheduleReconciliation,
  { flush: 'post' },
)

onMounted(async () => {
  loading.value = true
  try {
    await loadPlugins()
  } catch (error) {
    console.error('[plugins] discovery failed', error)
    showNotification('پلاگین‌ها', 'دریافت فهرست پلاگین‌ها ناموفق بود.', 'error')
  } finally {
    loading.value = false
    scheduleReconciliation()
  }
})

onBeforeUnmount(() => {
  unmounted = true
  enabledIds.value = []
  reconciliation = reconciliation.then(async () => {
    for (const pluginId of Array.from(activeInstances.keys())) {
      await disposePlugin(pluginId)
    }
  })
})
</script>

<style scoped>
.left-toolbar {
  width: 50px;
  background: var(--tv-bg-secondary);
  border-right: 1px solid var(--tv-border-color);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 8px;
  gap: 4px;
  flex-shrink: 0;
}
.tool-btn {
  width: 36px;
  height: 36px;
  background: transparent;
  border: none;
  border-radius: 4px;
  color: var(--tv-text-secondary);
  cursor: pointer;
  font-size: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.tool-btn:hover { background: var(--tv-bg-hover); color: var(--tv-text-primary); }
.tool-btn.active { background: rgba(41, 98, 255, .15); color: var(--tv-accent); }
.divider { width: 28px; height: 1px; background: var(--tv-border-color); margin: 4px 0; }
.loading-dot { color: var(--tv-text-secondary); font-size: 12px; }
.spacer { flex: 1; }
</style>
