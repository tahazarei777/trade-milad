<template>
  <aside class="left-toolbar">

    <!-- Price Alert -->
    <button
        v-for="plugin in alertPlugins"
        :key="plugin.manifest.id"
        class="tool-btn"
        :title="plugin.manifest.title"
        @click="togglePlugin(plugin)"
    >
      {{ plugin.manifest.icon || '🔔' }}
    </button>

    <div class="divider"></div>

    <!-- Pointer -->
    <button
        class="tool-btn"
        :class="{ active: activeDrawingTool === null }"
        title="اشاره‌گر"
        @click="selectDrawingTool(null)"
    >
      ↖
    </button>

    <!-- Categories -->
    <button
        v-for="category in categories"
        :key="category.id"
        class="tool-btn category-trigger"
        :class="{ active: activeCategory === category.id }"
        :title="category.label"
        :aria-expanded="activeCategory === category.id"
        :disabled="!drawingPluginReady"
        @click="toggleCategory(category.id)"
    >
      {{ category.icon }}
    </button>

    <div class="divider"></div>

    <!-- Other Plugins -->
    <button
        v-for="plugin in otherPlugins"
        :key="plugin.manifest.id"
        class="tool-btn"
        :class="{ active: isPluginEnabled(plugin) }"
        :title="plugin.manifest.title"
        @click="togglePlugin(plugin)"
    >
      {{ plugin.manifest.icon || '🧩' }}
    </button>

    <div v-if="loading" class="loading-dot">…</div>

    <div class="spacer"></div>

    <!-- Category Content -->
    <div
        v-if="selectedCategory"
        class="category-popover"
        @click.stop
    >
      <header class="popover-header">
        <strong>{{ selectedCategory.label }}</strong>
        <button class="close-btn" @click="activeCategory = null">
          ×
        </button>
      </header>

      <div class="popover-content">
        <button
            v-for="item in selectedCategory.items"
            :key="item.id"
            class="category-item"
            :class="{ active: isItemActive(item) }"
            :disabled="!drawingPluginReady"
            @click="handleCategoryItem(item)"
        >
          <span class="item-icon">{{ item.icon }}</span>

          <span class="item-label">
            {{ item.label }}
          </span>

          <span
              v-if="item.kind === 'action' && item.action === 'toggle-keep-drawing'"
              class="item-status"
          >
            {{ keepDrawing ? 'روشن' : 'خاموش' }}
          </span>

          <span
              v-if="item.kind === 'action' && item.action === 'cycle-magnet'"
              class="item-status"
          >
            {{ magnetLabel }}
          </span>

          <span
              v-if="item.kind === 'action' && item.action === 'toggle-object-tree'"
              class="item-status"
          >
            {{ objectTreeOpen ? 'باز' : 'بسته' }}
          </span>
        </button>
      </div>
    </div>

  </aside>
</template>

<script setup lang="ts">
import axios from 'axios'

import {computed, onBeforeUnmount, onMounted, ref, watch,} from 'vue'

import {type LoadedTool, loadPlugins, type PluginContext, tools,} from '../plugins/plugin_loader'

import {useChartContextStore} from '../stores/chart_context_store'
import {useMarketStore} from '../stores/market_store'

const DRAWING_PLUGIN_ID = 'drawing-tools'

type DrawingAction =
    | 'undo'
    | 'redo'
    | 'toggle-keep-drawing'
    | 'cycle-magnet'
    | 'toggle-object-tree'
    | 'clear-all'

interface DrawingToolItem {
  kind: 'tool'
  id: string
  label: string
  icon: string
}

interface DrawingActionItem {
  kind: 'action'
  id: string
  label: string
  icon: string
  action: DrawingAction
}

type CategoryItem = DrawingToolItem | DrawingActionItem

interface ToolbarCategory {
  id: string
  label: string
  icon: string
  items: CategoryItem[]
}

interface DrawingControlsState {
  activeTool: string | null
  keepDrawing: boolean
  magnet: 'off' | 'weak' | 'strong'
  treeOpen: boolean
}

const categories: ToolbarCategory[] = [
  {
    id: 'lines',
    label: 'خطوط و روندها',
    icon: '⌁',
    items: [
      {kind: 'tool', id: 'line', label: 'خط', icon: '／'},
      {kind: 'tool', id: 'segment', label: 'پاره‌خط', icon: '╱'},
      {kind: 'tool', id: 'trend_line', label: 'خط روند', icon: '⌁'},
      {kind: 'tool', id: 'ray', label: 'نیم‌خط', icon: '↗'},
      {kind: 'tool', id: 'horizontal_ray', label: 'نیم‌خط افقی', icon: '⟶'},
      {kind: 'tool', id: 'horizontal_line', label: 'خط افقی', icon: '―'},
      {kind: 'tool', id: 'vertical_line', label: 'خط عمودی', icon: '│'},
      {kind: 'tool', id: 'cross_line', label: 'خط متقاطع', icon: '＋'},
    ],
  },

  {
    id: 'measure',
    label: 'اندازه‌گیری',
    icon: '↔',
    items: [
      {kind: 'tool', id: 'measure', label: 'اندازه‌گیری', icon: '↔'},
      {kind: 'tool', id: 'price_range', label: 'محدوده قیمت', icon: '↕'},
      {kind: 'tool', id: 'date_range', label: 'محدوده زمانی', icon: '▥'},
      {
        kind: 'tool',
        id: 'date_price_range',
        label: 'محدوده زمان و قیمت',
        icon: '▧',
      },
    ],
  },

  {
    id: 'positions',
    label: 'موقعیت‌های معاملاتی',
    icon: '▤',
    items: [
      {
        kind: 'tool',
        id: 'long_position',
        label: 'موقعیت خرید (Long)',
        icon: '↗',
      },
      {
        kind: 'tool',
        id: 'short_position',
        label: 'موقعیت فروش (Short)',
        icon: '↘',
      },
    ],
  },

  {
    id: 'annotation',
    label: 'یادداشت‌گذاری',
    icon: 'T',
    items: [
      {
        kind: 'tool',
        id: 'text',
        label: 'افزودن متن',
        icon: 'T',
      },
    ],
  },

  {
    id: 'management',
    label: 'مدیریت ترسیم‌ها',
    icon: '⚙',
    items: [
      {
        kind: 'action',
        id: 'undo',
        label: 'بازگشت (Undo)',
        icon: '↶',
        action: 'undo',
      },
      {
        kind: 'action',
        id: 'redo',
        label: 'انجام مجدد (Redo)',
        icon: '↷',
        action: 'redo',
      },
      {
        kind: 'action',
        id: 'keep-drawing',
        label: 'ادامه رسم (Keep Drawing)',
        icon: '♧',
        action: 'toggle-keep-drawing',
      },
      {
        kind: 'action',
        id: 'magnet',
        label: 'حالت آهنربا',
        icon: '⌁',
        action: 'cycle-magnet',
      },
      {
        kind: 'action',
        id: 'object-tree',
        label: 'مدیریت اشیاء',
        icon: '☷',
        action: 'toggle-object-tree',
      },
      {
        kind: 'action',
        id: 'clear-all',
        label: 'پاک کردن تمام ترسیم‌ها',
        icon: '⌫',
        action: 'clear-all',
      },
    ],
  },
]

const ctxStore = useChartContextStore()
const market = useMarketStore()

const loading = ref(false)
const enabledIds = ref<string[]>([])

const activeCategory = ref<string | null>(null)
const activeDrawingTool = ref<string | null>(null)

const drawingPluginReady = ref(false)

const keepDrawing = ref(false)
const magnetMode = ref<'off' | 'weak' | 'strong'>('off')
const objectTreeOpen = ref(false)

const pendingDrawingTool = ref<string | null | undefined>(
    undefined,
)

const magnetLabel = computed(() => {
  const labels = {
    off: 'خاموش',
    weak: 'ضعیف',
    strong: 'قوی',
  }

  return labels[magnetMode.value]
})

const selectedCategory = computed(() =>
    categories.find(
        category => category.id === activeCategory.value,
    ) ?? null,
)

const alertPlugins = computed(() =>
    tools.value.filter(
        plugin => plugin.manifest.id === 'price-alert',
    ),
)

const otherPlugins = computed(() =>
    tools.value.filter(plugin =>
        plugin.manifest.id !== DRAWING_PLUGIN_ID &&
        plugin.manifest.id !== 'price-alert' &&
        plugin.manifest.placement !== 'none' &&
        plugin.manifest.placement !== 'topbar' &&
        plugin.manifest.placement !== 'panel',
    ),
)

interface ActiveInstance {
  plugin: LoadedTool
  context: PluginContext
  disposeContext: () => void
  marketKey: string
}

const ALWAYS_ACTIVE = new Set([
  DRAWING_PLUGIN_ID,
])

const activeInstances = new Map<string, ActiveInstance>()

function getPluginMarketKey(pluginId: string): string {
  const symbolKey = `${market.exchange}|${market.symbol}`

  if (pluginId === DRAWING_PLUGIN_ID) {
    return symbolKey
  }

  return `${symbolKey}|${market.timeframe}`
}

let reconciliation = Promise.resolve()
let unmounted = false

function isPluginEnabled(plugin: LoadedTool): boolean {
  return (
      ALWAYS_ACTIVE.has(plugin.manifest.id) ||
      enabledIds.value.includes(plugin.manifest.id)
  )
}

function isItemActive(item: CategoryItem): boolean {
  if (item.kind === 'tool') {
    return activeDrawingTool.value === item.id
  }

  switch (item.action) {
    case 'toggle-keep-drawing':
      return keepDrawing.value

    case 'cycle-magnet':
      return magnetMode.value !== 'off'

    case 'toggle-object-tree':
      return objectTreeOpen.value

    default:
      return false
  }
}

function toggleCategory(categoryId: string): void {
  activeCategory.value =
      activeCategory.value === categoryId
          ? null
          : categoryId
}

function dispatchDrawingTool(toolId: string | null): void {
  window.dispatchEvent(
      new CustomEvent('trade:drawing-tool-select', {
        detail: {toolId},
      }),
  )
}

function selectDrawingTool(toolId: string | null): void {
  activeDrawingTool.value = toolId
  activeCategory.value = null

  if (drawingPluginReady.value) {
    dispatchDrawingTool(toolId)
    pendingDrawingTool.value = undefined
  } else {
    pendingDrawingTool.value = toolId
  }
}

function dispatchDrawingAction(action: DrawingAction): void {
  if (!drawingPluginReady.value) return

  window.dispatchEvent(
      new CustomEvent('trade:drawing-action', {
        detail: {action},
      }),
  )
}

function handleCategoryItem(item: CategoryItem): void {
  if (item.kind === 'tool') {
    selectDrawingTool(item.id)
    return
  }

  dispatchDrawingAction(item.action)
}

function handleDrawingControlsState(event: Event): void {
  const customEvent =
      event as CustomEvent<DrawingControlsState>

  const state = customEvent.detail

  if (!state) return

  activeDrawingTool.value = state.activeTool ?? null
  keepDrawing.value = state.keepDrawing === true
  magnetMode.value = state.magnet ?? 'off'
  objectTreeOpen.value = state.treeOpen === true
}

watch(drawingPluginReady, ready => {
  if (
      !ready ||
      pendingDrawingTool.value === undefined
  ) {
    return
  }

  dispatchDrawingTool(
      pendingDrawingTool.value,
  )

  pendingDrawingTool.value = undefined
})

function handleOutsidePointer(event: PointerEvent): void {
  const target = event.target

  if (!(target instanceof Element)) return

  if (
      !target.closest('.category-popover') &&
      !target.closest('.category-trigger')
  ) {
    activeCategory.value = null
  }
}

function showNotification(
    title: string,
    message: string,
    level: 'info' | 'success' | 'warning' | 'error' = 'info',
): void {
  window.dispatchEvent(
      new CustomEvent('trade:plugin-notification', {
        detail: {title, message, level},
      }),
  )
}

function buildContext(pluginId: string): {
  context: PluginContext
  dispose: () => void
  marketKey: string
} {
  const chart = ctxStore.chart
  const series = ctxStore.series
  const container = ctxStore.container

  if (!chart || !series || !container) {
    throw new Error('Chart is not ready yet')
  }

  const marketSnapshot = {
    get exchange() {
      return market.exchange
    },

    get symbol() {
      return market.symbol
    },

    get timeframe() {
      return market.timeframe
    },

    get lastPrice() {
      const candles = market.candles
      return candles.length
          ? candles[candles.length - 1].close
          : null
    },
  }

  const marketKey = getPluginMarketKey(pluginId)

  const disposers = new Set<() => void>()
  let disposed = false

  const registerDisposer = (
      callback: () => void,
  ): (() => void) => {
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
      debug: (...args) =>
          console.debug(`[plugin:${pluginId}]`, ...args),

      info: (...args) =>
          console.info(`[plugin:${pluginId}]`, ...args),

      warn: (...args) =>
          console.warn(`[plugin:${pluginId}]`, ...args),

      error: (...args) =>
          console.error(`[plugin:${pluginId}]`, ...args),
    },

    onMarketUpdate(callback) {
      const stop = watch(
          () => {
            const candles = market.candles

            return candles.length
                ? candles[candles.length - 1]
                : null
          },

          (candle, previous) => {
            if (!disposed && candle) {
              callback(candle, previous ?? null)
            }
          },

          {flush: 'sync'},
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
        console.error(
            `[plugin:${pluginId}] cleanup failed`,
            error,
        )
      }
    }

    disposers.clear()
  }

  return {context, dispose, marketKey}
}

async function disposePlugin(pluginId: string): Promise<void> {
  const instance = activeInstances.get(pluginId)

  if (!instance) return

  activeInstances.delete(pluginId)

  if (pluginId === DRAWING_PLUGIN_ID) {
    drawingPluginReady.value = false
    pendingDrawingTool.value = activeDrawingTool.value
  }

  try {
    await instance.plugin.module.deactivate?.(
        instance.context,
    )
  } catch (error) {
    console.error(
        `[plugins] deactivate failed: ${pluginId}`,
        error,
    )
  } finally {
    instance.disposeContext()
  }
}


async function reconcilePlugins(): Promise<void> {
  const desired = new Set(enabledIds.value)

  // Drawing Tools stays active while timeframe changes.
  for (const id of ALWAYS_ACTIVE) {
    if (
        tools.value.some(plugin => plugin.manifest.id === id)
    ) {
      desired.add(id)
    }
  }

  const currentChart = ctxStore.chart
  const currentSeries = ctxStore.series
  const currentContainer = ctxStore.container

  // Dispose only when the actual plugin context or its
  // relevant market identity has changed.
  for (const [pluginId, instance] of activeInstances) {
    const stale =
        !currentChart ||
        instance.context.chart !== currentChart ||
        instance.context.series !== currentSeries ||
        instance.context.container !== currentContainer ||
        instance.marketKey !== getPluginMarketKey(pluginId)

    if (!desired.has(pluginId) || stale) {
      await disposePlugin(pluginId)
    }
  }

  if (
      !currentChart ||
      !currentSeries ||
      !currentContainer ||
      unmounted
  ) {
    return
  }

  for (const pluginId of desired) {
    if (activeInstances.has(pluginId)) continue

    const plugin = tools.value.find(
        item => item.manifest.id === pluginId,
    )

    if (!plugin) continue

    const built = buildContext(pluginId)

    try {
      await plugin.module.activate(built.context)

      // Use the same identity function used during activation.
      const stillCurrent =
          !unmounted &&
          desired.has(pluginId) &&
          ctxStore.chart === built.context.chart &&
          ctxStore.series === built.context.series &&
          ctxStore.container === built.context.container &&
          getPluginMarketKey(pluginId) === built.marketKey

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

      if (pluginId === DRAWING_PLUGIN_ID) {
        drawingPluginReady.value = true
      }

    } catch (error) {
      try {
        await plugin.module.deactivate?.(built.context)
      } catch (cleanupError) {
        console.error(cleanupError)
      }

      built.dispose()

      if (!ALWAYS_ACTIVE.has(pluginId)) {
        enabledIds.value =
            enabledIds.value.filter(id => id !== pluginId)
      }

      console.error(
          `[plugins] activate failed: ${pluginId}`,
          error,
      )

      showNotification(
          'خطای پلاگین',
          `فعال‌سازی «${plugin.manifest.title}» ناموفق بود.`,
          'error',
      )
    }
  }
}

function scheduleReconciliation(): void {
  reconciliation = reconciliation
      .then(reconcilePlugins)
      .catch(error => {
        console.error('[plugins] manager error', error)
      })
}

function togglePlugin(plugin: LoadedTool): void {
  const pluginId = plugin.manifest.id

  if (ALWAYS_ACTIVE.has(pluginId)) {
    scheduleReconciliation()
    return
  }

  if (enabledIds.value.includes(pluginId)) {
    enabledIds.value =
        enabledIds.value.filter(id => id !== pluginId)
  } else {
    const mode =
        plugin.manifest.activation_mode || 'exclusive'

    if (mode === 'exclusive') {
      const exclusiveIds = new Set(
          tools.value
              .filter(
                  item =>
                      (item.manifest.activation_mode || 'exclusive') ===
                      'exclusive',
              )
              .map(item => item.manifest.id),
      )

      enabledIds.value = enabledIds.value.filter(
          id => !exclusiveIds.has(id),
      )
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
    {flush: 'post'},
)

onMounted(async () => {
  window.addEventListener(
      'trade:drawing-controls-state',
      handleDrawingControlsState,
  )

  window.addEventListener(
      'pointerdown',
      handleOutsidePointer,
  )

  loading.value = true

  try {
    await loadPlugins()
  } catch (error) {
    console.error('[plugins] discovery failed', error)
  } finally {
    loading.value = false
    scheduleReconciliation()
  }
})

onBeforeUnmount(() => {
  unmounted = true

  window.removeEventListener(
      'trade:drawing-controls-state',
      handleDrawingControlsState,
  )

  window.removeEventListener(
      'pointerdown',
      handleOutsidePointer,
  )

  enabledIds.value = []

  reconciliation = reconciliation.then(async () => {
    for (const id of Array.from(activeInstances.keys())) {
      await disposePlugin(id)
    }
  })
})
</script>

<style scoped>
.left-toolbar {
  position: relative;
  z-index: 100;
  width: 50px;
  min-width: 50px;
  height: 100%;
  box-sizing: border-box;

  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;

  padding: 8px 0;

  background: var(--tv-bg-secondary);
  border-right: 1px solid var(--tv-border-color);
  flex-shrink: 0;

  overflow-y: auto;
  overflow-x: visible;
  scrollbar-width: thin;
}

.tool-btn {
  width: 36px;
  min-width: 36px;
  height: 36px;
  min-height: 36px;

  display: flex;
  align-items: center;
  justify-content: center;

  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;

  color: var(--tv-text-secondary);
  font-size: 19px;
  cursor: pointer;
}

.tool-btn:hover {
  background: var(--tv-bg-hover);
  color: var(--tv-text-primary);
}

.tool-btn.active {
  background: rgba(41, 98, 255, .15);
  border-color: rgba(41, 98, 255, .35);
  color: var(--tv-accent);
}

.tool-btn:disabled {
  opacity: .4;
  cursor: not-allowed;
}

.divider {
  width: 28px;
  height: 1px;
  min-height: 1px;
  background: var(--tv-border-color);
  margin: 4px 0;
}

.spacer {
  flex: 1;
  min-height: 8px;
}

.loading-dot {
  color: var(--tv-text-secondary);
  font-size: 12px;
}

.category-popover {
  position: fixed;
  top: 58px;
  left: 58px;

  width: 250px;
  max-width: calc(100vw - 75px);
  max-height: calc(100vh - 75px);

  display: flex;
  flex-direction: column;

  background: var(--tv-bg-secondary);
  border: 1px solid var(--tv-border-color);
  border-radius: 7px;

  box-shadow: 0 10px 30px rgba(0, 0, 0, .35);

  overflow: hidden;
  direction: rtl;
}

.popover-header {
  min-height: 42px;
  display: flex;
  align-items: center;
  justify-content: space-between;

  padding: 0 12px;

  border-bottom: 1px solid var(--tv-border-color);
  color: var(--tv-text-primary);
  font-size: 13px;
}

.close-btn {
  width: 27px;
  height: 27px;
  border: 0;
  border-radius: 4px;

  background: transparent;
  color: var(--tv-text-secondary);

  font-size: 19px;
  cursor: pointer;
}

.close-btn:hover {
  background: var(--tv-bg-hover);
  color: var(--tv-text-primary);
}

.popover-content {
  padding: 6px;
  overflow-y: auto;
}

.category-item {
  width: 100%;
  min-height: 38px;

  display: flex;
  align-items: center;
  gap: 9px;

  padding: 6px 9px;

  border: 1px solid transparent;
  border-radius: 5px;

  background: transparent;
  color: var(--tv-text-secondary);

  text-align: right;
  cursor: pointer;
  font-size: 12px;
}

.category-item:hover {
  background: var(--tv-bg-hover);
  color: var(--tv-text-primary);
}

.category-item.active {
  background: rgba(41, 98, 255, .15);
  border-color: rgba(41, 98, 255, .3);
  color: var(--tv-accent);
}

.category-item:disabled {
  opacity: .4;
  cursor: not-allowed;
}

.item-icon {
  width: 25px;
  min-width: 25px;
  text-align: center;
  font-size: 17px;
}

.item-label {
  flex: 1;
}

.item-status {
  font-size: 10px;
  color: var(--tv-text-secondary);
}
</style>