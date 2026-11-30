<template>
  <aside class="left-toolbar" aria-label="ابزارهای رسم">
    <button
        class="tool-btn"
        :class="{ active: activeDrawingTool === null && !activeCategory }"
        type="button" title="نشانگر" aria-label="نشانگر"
        @click="selectDrawingTool(null)"
    >
      <UiIcon name="crosshair" />
    </button>

    <div class="divider"></div>
    <button
        v-for="category in categories"
        :key="category.id"
        class="tool-btn category-trigger"
        :class="{ active: activeCategory === category.id || category.items.some(item => item.id === activeDrawingTool) }"
        type="button" :title="category.label" :aria-label="category.label"
        :aria-expanded="activeCategory === category.id"
        :disabled="!drawingPluginReady"
        @click="toggleCategory(category.id)"
    >
      <UiIcon :name="category.id" />
    </button>

    <div v-if="otherPlugins.length" class="divider"></div>

    <!-- Other Plugins -->
    <button
        v-for="plugin in otherPlugins"
        :key="plugin.manifest.id"
        class="tool-btn"
        :class="{ active: isPluginEnabled(plugin) }"
        :title="plugin.manifest.title"
        @click="togglePlugin(plugin)"
    >
      <span v-if="plugin.manifest.icon">{{ plugin.manifest.icon }}</span>
      <UiIcon v-else name="plugin" />
    </button>

    <div v-if="loading" class="loading-dot">…</div>

    <div class="spacer"></div><div class="divider"></div>
    <button type="button" class="tool-btn" :disabled="!drawingPluginReady" :class="{ active: magnetMode !== 'off' }"
      :title="'آهنربا · ' + magnetLabel" aria-label="حالت آهنربا" @click="dispatchDrawingAction('cycle-magnet')"><UiIcon name="magnet" /></button>
    <button type="button" class="tool-btn" :disabled="!drawingPluginReady" :class="{ active: objectTreeOpen }"
      title="مدیریت اشیاء" aria-label="مدیریت اشیاء" @click="dispatchDrawingAction('toggle-object-tree')"><UiIcon name="layers" /></button>

    <!-- Category Content -->
    <div
        v-if="selectedCategory"
        class="category-popover"
        @click.stop
    >
      <header class="popover-header">
        <strong>{{ selectedCategory.label }}</strong>
        <button class="icon-btn" type="button" aria-label="بستن ابزارها" @click="activeCategory = null">
          <UiIcon name="close" :size="16" />
        </button>
      </header>

      <div class="popover-content">
        <div v-for="item in selectedCategory.items" :key="item.id" class="category-item-row">
          <button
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

          <button
              v-if="item.kind === 'tool'"
              class="category-settings-btn"
              type="button"
              title="تنظیمات پیش‌فرض این ابزار"
              aria-label="تنظیمات پیش‌فرض این ابزار"
              :disabled="!drawingPluginReady"
              @click.stop="openToolSettings(item.id)"
          >
            <UiIcon name="bookmark" :size="15" />
          </button>
        </div>
      </div>
    </div>

    <DrawingObjectActions
        v-if="focusedDrawing"
        :drawing="focusedDrawing.drawing"
        :position="focusedDrawing.position"
        @action="handleDrawingObjectAction"
    />

    <DrawingSettingsModal
        v-if="settingsDialog"
        :visible="true"
        :mode="settingsDialog.mode"
        :tool-id="settingsDialog.toolId"
        :kind="settingsDialog.kind"
        :direction="settingsDialog.direction"
        :initial-values="settingsDialog.initialValues"
        :position="settingsDialog.position"
        @close="closeSettingsDialog"
        @save="saveSettings"
    />

  </aside>
</template>

<script setup lang="ts">
import axios from 'axios'
import UiIcon from './UiIcon.vue'
import DrawingSettingsModal from './DrawingSettingsModal.vue'
import DrawingObjectActions from './DrawingObjectActions.vue'
import { buildDrawingSettingsForm, drawingKindFromToolId, saveDrawingToolSettingsToServer, syncDrawingToolSettingsFromServer, type DrawingSettingsForm } from '../services/drawing-settings.service'

import {computed, onBeforeUnmount, onMounted, ref, watch,} from 'vue'

import {type LoadedTool, loadPlugins, type PluginContext, tools,} from '../plugins/plugin_loader'

import {useChartContextStore} from '../stores/chart_context_store'
import {useMarketStore} from '../stores/market_store'
import {DrawingEngineHost} from '../services/drawing-engine.service'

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
  id: 'lines' | 'measure' | 'positions' | 'annotation' | 'fibonacci' | 'channels' | 'shapes' | 'patterns' | 'advanced' | 'management'
  label: string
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
    id: 'fibonacci',
    label: 'فیبوناچی و گن',
    items: [
      {kind: 'tool', id: 'fib_retracement', label: 'فیبوناچی اصلاحی', icon: 'F'},
      {kind: 'tool', id: 'trend_based_fib_extension', label: 'فیبوناچی گسترشی', icon: 'F+'},
      {kind: 'tool', id: 'fib_channel', label: 'کانال فیبوناچی', icon: '║'},
      {kind: 'tool', id: 'fib_time_zone', label: 'ناحیه زمانی فیبوناچی', icon: 'T'},
      {kind: 'tool', id: 'fib_circles', label: 'دایره‌های فیبوناچی', icon: '◯'},
      {kind: 'tool', id: 'fib_spiral', label: 'مارپیچ فیبوناچی', icon: '◎'},
      {kind: 'tool', id: 'fib_speed_resistance_fan', label: 'بادبزن فیبوناچی', icon: '◁'},
      {kind: 'tool', id: 'fib_speed_resistance_arcs', label: 'قوس فیبوناچی', icon: '⌒'},
      {kind: 'tool', id: 'fib_wedge', label: 'گوه فیبوناچی', icon: '◿'},
      {kind: 'tool', id: 'gann_fan', label: 'بادبزن گن', icon: '⌁'},
      {kind: 'tool', id: 'gann_box', label: 'جعبه گن', icon: '▣'},
      {kind: 'tool', id: 'gann_square', label: 'مربع گن', icon: '□'},
      {kind: 'tool', id: 'gann_square_fixed', label: 'مربع ثابت گن', icon: '▢'},
      {kind: 'tool', id: 'pitchfan', label: 'بادبزن پیچ', icon: '◁'},
    ],
  },
  {
    id: 'channels',
    label: 'کانال‌ها و چنگال‌ها',
    items: [
      {kind: 'tool', id: 'parallel_channel', label: 'کانال موازی', icon: '∥'},
      {kind: 'tool', id: 'regression_trend', label: 'روند رگرسیون', icon: '╱'},
      {kind: 'tool', id: 'disjoint_channel', label: 'کانال جداشده', icon: '∥'},
      {kind: 'tool', id: 'flat_top_bottom', label: 'سقف و کف تخت', icon: '⊓'},
      {kind: 'tool', id: 'pitchfork', label: 'چنگال اندروز', icon: '⋔'},
      {kind: 'tool', id: 'schiff_pitchfork', label: 'چنگال شیف', icon: '⋔'},
      {kind: 'tool', id: 'modified_schiff_pitchfork', label: 'چنگال شیف اصلاح‌شده', icon: '⋔'},
      {kind: 'tool', id: 'inside_pitchfork', label: 'چنگال داخلی', icon: '⋔'},
    ],
  },
  {
    id: 'shapes',
    label: 'اشکال و فلش‌ها',
    items: [
      {kind: 'tool', id: 'rectangle', label: 'مستطیل', icon: '□'},
      {kind: 'tool', id: 'rotated_rectangle', label: 'مستطیل چرخیده', icon: '▱'},
      {kind: 'tool', id: 'circle', label: 'دایره', icon: '○'},
      {kind: 'tool', id: 'ellipse', label: 'بیضی', icon: '⬭'},
      {kind: 'tool', id: 'triangle', label: 'مثلث', icon: '△'},
      {kind: 'tool', id: 'arrow', label: 'فلش', icon: '↗'},
      {kind: 'tool', id: 'arrow_marker', label: 'فلش دو نقطه‌ای', icon: '➤'},
      {kind: 'tool', id: 'arrow_mark_up', label: 'فلش رو به بالا', icon: '↑'},
      {kind: 'tool', id: 'arrow_mark_down', label: 'فلش رو به پایین', icon: '↓'},
      {kind: 'tool', id: 'brush', label: 'قلم آزاد', icon: '✎'},
      {kind: 'tool', id: 'highlighter', label: 'هایلایتر', icon: '▰'},
      {kind: 'tool', id: 'polyline', label: 'خط چندبخشی', icon: '⌁'},
      {kind: 'tool', id: 'path', label: 'مسیر آزاد', icon: '〰'},
      {kind: 'tool', id: 'arc', label: 'کمان', icon: '⌒'},
      {kind: 'tool', id: 'curve', label: 'منحنی', icon: '∿'},
      {kind: 'tool', id: 'double_curve', label: 'منحنی دوگانه', icon: '∿∿'},
    ],
  },
  {
    id: 'patterns',
    label: 'الگوها و امواج',
    items: [
      {kind: 'tool', id: 'abcd_pattern', label: 'الگوی ABCD', icon: 'A-B-C-D'},
      {kind: 'tool', id: 'xabcd_pattern', label: 'الگوی XABCD', icon: 'X-A-B-C-D'},
      {kind: 'tool', id: 'cypher_pattern', label: 'الگوی سایفر', icon: 'X'},
      {kind: 'tool', id: 'head_and_shoulders', label: 'سر و شانه', icon: 'M'},
      {kind: 'tool', id: 'triangle_pattern', label: 'الگوی مثلث', icon: '△'},
      {kind: 'tool', id: 'three_drives_pattern', label: 'سه حرکت', icon: 'Ⅲ'},
      {kind: 'tool', id: 'elliott_impulse', label: 'موج محرک الیوت', icon: '12345'},
      {kind: 'tool', id: 'elliott_correction', label: 'موج اصلاحی الیوت', icon: 'ABC'},
      {kind: 'tool', id: 'elliott_triangle', label: 'مثلث الیوت', icon: 'ABCDE'},
      {kind: 'tool', id: 'elliott_double_combo', label: 'ترکیب دوگانه الیوت', icon: 'WXY'},
      {kind: 'tool', id: 'elliott_triple_combo', label: 'ترکیب سه‌گانه الیوت', icon: 'WXYXZ'},
      {kind: 'tool', id: 'cyclic_lines', label: 'خطوط چرخه‌ای', icon: '↻'},
      {kind: 'tool', id: 'time_cycles', label: 'چرخه‌های زمانی', icon: '◷'},
      {kind: 'tool', id: 'sine_line', label: 'موج سینوسی', icon: '∿'},
    ],
  },
  {
    id: 'advanced',
    label: 'پیش‌بینی و یادداشت',
    items: [
      {kind: 'tool', id: 'position_forecast', label: 'پیش‌بینی موقعیت', icon: '↗'},
      {kind: 'tool', id: 'bar_pattern', label: 'الگوی کندل‌ها', icon: '▥'},
      {kind: 'tool', id: 'ghost_feed', label: 'حرکت فرضی قیمت', icon: '⋯'},
      {kind: 'tool', id: 'sector', label: 'سکتور', icon: '◢'},
      {kind: 'tool', id: 'note', label: 'یادداشت', icon: '▤'},
      {kind: 'tool', id: 'price_note', label: 'یادداشت قیمت', icon: '$'},
      {kind: 'tool', id: 'pin', label: 'پین', icon: '⌖'},
      {kind: 'tool', id: 'callout', label: 'کادر توضیح', icon: '▱'},
      {kind: 'tool', id: 'comment', label: 'نظر', icon: '☷'},
      {kind: 'tool', id: 'price_label', label: 'برچسب قیمت', icon: '$'},
      {kind: 'tool', id: 'signpost', label: 'تابلو', icon: '⚑'},
      {kind: 'tool', id: 'flag_mark', label: 'علامت پرچم', icon: '⚑'},
    ],
  },
  {
    id: 'management',
    label: 'مدیریت ترسیم‌ها',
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


interface SettingsDialogState {
  mode: 'tool' | 'drawing'
  toolId: string
  kind: string
  direction: 'long' | 'short' | null
  drawingId?: string
  position?: { x: number; y: number }
  initialValues: DrawingSettingsForm
}

const settingsDialog = ref<SettingsDialogState | null>(null)

interface FocusedDrawingState {
  drawing: {
    id: string
    kind: string
    locked?: boolean
    points?: Array<{ time: number | string; price: number }>
    style?: Record<string, any>
    text?: string
    name?: string
  }
  position: { x: number; y: number }
}

const focusedDrawing = ref<FocusedDrawingState | null>(null)

function openToolSettings(toolId: string): void {
  const kind = drawingKindFromToolId(toolId)
  const canonicalToolId = toolId
  settingsDialog.value = {
    mode: 'tool',
    toolId: canonicalToolId,
    kind,
    direction: kind === 'long-position' ? 'long' : kind === 'short-position' ? 'short' : null,
    initialValues: buildDrawingSettingsForm({
      toolId: canonicalToolId,
      kind,
      mode: 'tool',
    }),
  }
  activeCategory.value = null
}

function handleDrawingSettingsRequest(event: Event): void {
  const detail = (event as CustomEvent<{
    drawing?: {
      id: string
      kind: string
      points?: Array<{ time: number | string; price: number }>
      style?: Record<string, any>
      text?: string
      name?: string
    }
    position?: { x: number; y: number }
  }>).detail
  const drawing = detail?.drawing
  if (!drawing?.id || !drawing.kind) return

  try {
    const toolId = drawing.kind.replace(/-/g, '_')
    const initialValues = buildDrawingSettingsForm({
      toolId,
      kind: drawing.kind,
      mode: 'drawing',
      drawing,
    })
    settingsDialog.value = {
      mode: 'drawing',
      toolId,
      kind: drawing.kind,
      direction: drawing.kind === 'long-position' ? 'long' : drawing.kind === 'short-position' ? 'short' : null,
      drawingId: drawing.id,
      position: detail?.position,
      initialValues,
    }
    activeCategory.value = null
  } catch (error) {
    console.error('[drawing-settings] could not open drawing settings', error)
    showNotification(
      'تنظیمات ترسیم',
      error instanceof Error ? error.message : 'باز کردن تنظیمات این شکل ناموفق بود.',
      'error',
    )
  }
}

function closeSettingsDialog(): void {
  const dialog = settingsDialog.value
  if (dialog?.mode === 'drawing' && dialog.drawingId) {
    window.dispatchEvent(new CustomEvent('trade:drawing-settings-dismiss', {
      detail: { drawingId: dialog.drawingId },
    }))
  }
  settingsDialog.value = null
}

function handleDrawingObjectFocus(event: Event): void {
  const detail = (event as CustomEvent<FocusedDrawingState>).detail
  if (!detail?.drawing?.id || !detail.drawing.kind || !detail.position) {
    focusedDrawing.value = null
    return
  }

  focusedDrawing.value = {
    drawing: { ...detail.drawing },
    position: { ...detail.position },
  }
}

function handleDrawingObjectPosition(event: Event): void {
  const detail = (event as CustomEvent<{
    drawingId?: string
    position?: { x: number; y: number }
  }>).detail
  if (!detail?.drawingId || !detail.position) return

  if (focusedDrawing.value?.drawing.id === detail.drawingId) {
    focusedDrawing.value = {
      ...focusedDrawing.value,
      position: { ...detail.position },
    }
  }

  if (
    settingsDialog.value?.mode === 'drawing' &&
    settingsDialog.value.drawingId === detail.drawingId
  ) {
    settingsDialog.value = {
      ...settingsDialog.value,
      position: detail.position,
    }
  }
}

function handleDrawingObjectBlur(): void {
  focusedDrawing.value = null
  if (settingsDialog.value?.mode === 'drawing') settingsDialog.value = null
}

function handleDrawingObjectAction(action: 'delete' | 'hide' | 'toggle-lock' | 'settings'): void {
  const focused = focusedDrawing.value
  if (!focused) return

  if (action === 'settings') {
    focusedDrawing.value = null
    window.dispatchEvent(new CustomEvent('trade:drawing-settings-request', {
      detail: focused,
    }))
    return
  }

  window.dispatchEvent(new CustomEvent('trade:drawing-object-action', {
    detail: {
      drawingId: focused.drawing.id,
      action,
    },
  }))

  if (action === 'delete' || action === 'hide') {
    focusedDrawing.value = null
  }
}

function closeFocusedDrawingActions(): void {
  const focused = focusedDrawing.value
  focusedDrawing.value = null
  if (!focused) return
  window.dispatchEvent(new CustomEvent('trade:drawing-settings-dismiss', {
    detail: { drawingId: focused.drawing.id },
  }))
}

async function saveSettings(values: DrawingSettingsForm): Promise<void> {
  const dialog = settingsDialog.value
  if (!dialog) return

  if (dialog.mode === 'tool') {
    try {
      await saveDrawingToolSettingsToServer(dialog.toolId, values)
      showNotification('تنظیمات ابزار', 'تنظیمات پیش‌فرض این ابزار در مرورگر و بک‌اند ذخیره شد.', 'success')
    } catch (error) {
      showNotification(
        'ذخیره تنظیمات',
        error instanceof Error ? error.message : 'ذخیره تنظیمات ناموفق بود.',
        'warning',
      )
      return
    }
  } else if (dialog.drawingId) {
    window.dispatchEvent(new CustomEvent('trade:drawing-settings-apply', {
      detail: { drawingId: dialog.drawingId, values },
    }))
    window.dispatchEvent(new CustomEvent('trade:drawing-settings-dismiss', {
      detail: { drawingId: dialog.drawingId },
    }))
  }

  settingsDialog.value = null
}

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

const ALWAYS_ACTIVE = new Set<string>()

const activeInstances = new Map<string, ActiveInstance>()

function getPluginMarketKey(_pluginId: string): string {
  return `${market.exchange}|${market.symbol}|${market.timeframe}`
}

let reconciliation = Promise.resolve()
let unmounted = false

let drawingSettingsSyncPromise: Promise<void> | null = null

function ensureDrawingSettingsSynced(): Promise<void> {
  if (!drawingSettingsSyncPromise) {
    drawingSettingsSyncPromise = syncDrawingToolSettingsFromServer().catch(error => {
      // Local settings remain usable when the backend is offline.
      console.warn('[drawing-settings] server sync failed; using local settings', error)
    })
  }
  return drawingSettingsSyncPromise
}

let drawingEngineHost: DrawingEngineHost | null = null
let drawingEngineSequence = 0
let drawingEngineQueue: Promise<void> = Promise.resolve()

async function reconcileDrawingEngine(sequence: number): Promise<void> {
  drawingPluginReady.value = false

  const previousHost = drawingEngineHost
  drawingEngineHost = null

  if (previousHost) {
    pendingDrawingTool.value = activeDrawingTool.value
    await previousHost.destroy()
  }

  if (sequence !== drawingEngineSequence || unmounted) return

  const chart = ctxStore.chart
  const series = ctxStore.series
  const container = ctxStore.container

  if (!chart || !series || !container) return

  await ensureDrawingSettingsSynced()
  if (sequence !== drawingEngineSequence || unmounted) return

  const marketSnapshot = {
    exchange: market.exchange,
    symbol: market.symbol,
    timeframe: market.timeframe,
  }

  const host = new DrawingEngineHost(
      chart,
      series,
      container,
      () => marketSnapshot,
      showNotification,
  )

  drawingEngineHost = host

  try {
    await host.start()

    if (sequence !== drawingEngineSequence || unmounted) {
      await host.destroy()
      if (drawingEngineHost === host) drawingEngineHost = null
      return
    }

    drawingPluginReady.value = true
  } catch (error) {
    await host.destroy()
    console.error('[drawing-engine] initialization failed', error)
    showNotification(
        'خطای ابزار رسم',
        error instanceof Error ? error.message : 'راه‌اندازی موتور رسم ناموفق بود.',
        'error',
    )
    if (drawingEngineHost === host) drawingEngineHost = null
  }
}

function scheduleDrawingEngineReconciliation(): void {
  const sequence = ++drawingEngineSequence
  drawingEngineQueue = drawingEngineQueue
      .then(() => reconcileDrawingEngine(sequence))
      .catch(error => {
        console.error('[drawing-engine] reconciliation failed', error)
      })
}

watch(
    () => [
      ctxStore.chart,
      ctxStore.series,
      ctxStore.container,
      market.exchange,
      market.symbol,
      market.timeframe,
    ] as const,
    scheduleDrawingEngineReconciliation,
    {flush: 'post', immediate: true},
)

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
  keepDrawing.value = state.keepDrawing
  magnetMode.value = state.magnet ?? 'off'
  objectTreeOpen.value = state.treeOpen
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

function handleEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    activeCategory.value = null
    if (settingsDialog.value) closeSettingsDialog()
    else if (focusedDrawing.value) closeFocusedDrawingActions()
  }
}

function handleOutsidePointer(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return

  if (
    !target.closest('.category-popover') &&
    !target.closest('.category-trigger')
  ) {
    activeCategory.value = null
  }

  if (
    focusedDrawing.value &&
    !target.closest('.drawing-object-actions') &&
    !target.closest('.tv-chart-container')
  ) {
    closeFocusedDrawingActions()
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
  window.addEventListener('keydown', handleEscape)
  window.addEventListener(
      'trade:drawing-controls-state',
      handleDrawingControlsState,
  )
  window.addEventListener('trade:drawing-settings-request', handleDrawingSettingsRequest)
  window.addEventListener('trade:drawing-object-focus', handleDrawingObjectFocus)
  window.addEventListener('trade:drawing-object-position', handleDrawingObjectPosition)
  window.addEventListener('trade:drawing-object-blur', handleDrawingObjectBlur)

  window.addEventListener(
      'pointerdown',
      handleOutsidePointer,
  )

  loading.value = true

  await ensureDrawingSettingsSynced()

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
  window.removeEventListener('keydown', handleEscape)
  unmounted = true
  drawingEngineSequence += 1
  const currentDrawingHost = drawingEngineHost
  drawingEngineHost = null
  if (currentDrawingHost) void currentDrawingHost.destroy()

  window.removeEventListener(
      'trade:drawing-controls-state',
      handleDrawingControlsState,
  )
  window.removeEventListener('trade:drawing-settings-request', handleDrawingSettingsRequest)
  window.removeEventListener('trade:drawing-object-focus', handleDrawingObjectFocus)
  window.removeEventListener('trade:drawing-object-position', handleDrawingObjectPosition)
  window.removeEventListener('trade:drawing-object-blur', handleDrawingObjectBlur)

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
.left-toolbar { position: relative; z-index: 100; flex: none; width: 49px; display: flex; flex-direction: column; align-items: center; min-height: 0; gap: 3px; padding: 7px 0; background: var(--tv-bg-secondary); border-right: 2px solid #0b0e15; overflow-y: auto; scrollbar-width: none; }
.tool-btn { flex: none; width: 36px; height: 36px; display: grid; place-items: center; padding: 0; color: #bfc8d9; border-radius: 5px; }
.tool-btn svg { width: 21px; height: 21px; }
.tool-btn:hover { background: var(--tv-bg-hover); color: white; }
.tool-btn.active { color: var(--tv-accent); background: var(--tv-selected); }
.tool-btn:disabled { opacity: .45; }
.category-trigger { position: relative; }
.category-trigger::after { content: ''; position: absolute; right: 2px; bottom: 4px; border: 2px solid transparent; border-right-color: #67758e; border-bottom-color: #67758e; }
.divider { width: 24px; height: 1px; margin: 3px 0; background: var(--tv-border-color); flex: none; }
.spacer { flex: 1; min-height: 4px; }
.loading-dot { color: var(--tv-text-secondary); font-size: 12px; }
.category-popover { position: fixed; top: 59px; left: 54px; width: 250px; max-width: calc(100vw - 62px); max-height: calc(100dvh - 72px); display: flex; flex-direction: column; overflow: hidden; direction: rtl; background: var(--tv-surface); border: 1px solid #354054; border-radius: 8px; box-shadow: 0 12px 36px #05070c88; }
.popover-header { min-height: 42px; padding: 0 10px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--tv-border-color); font-size: 13px; }
.popover-content { padding: 5px; overflow: auto; }
.category-item-row { display: flex; align-items: center; gap: 4px; }
.category-item { flex: 1; min-width: 0; min-height: 34px; display: flex; align-items: center; gap: 8px; padding: 4px 8px; color: #c1cada; text-align: right; font-size: 12px; border-radius: 4px; }
.category-settings-btn { flex: none; width: 30px; height: 30px; display: grid; place-items: center; border: 1px solid var(--tv-border-color); border-radius: 5px; color: #9eabc0; background: #171d29; cursor: pointer; }
.category-settings-btn:hover { color: var(--tv-accent); background: var(--tv-bg-hover); }
.category-settings-btn:disabled { opacity: .45; cursor: not-allowed; }
.category-item:hover { background: var(--tv-bg-hover); }
.category-item.active { background: var(--tv-selected); color: var(--tv-accent); }
.item-icon { min-width: 30px; text-align: center; color: #9faecc; font-size: 13px; }
.item-label { flex: 1; }
.item-status { color: var(--tv-text-secondary); font-size: 10px; }
@media (max-width: 590px) {
  .left-toolbar { width: 39px; padding-block: 4px; gap: 2px; }
  .tool-btn { width: 31px; height: 33px; }
  .tool-btn svg { width: 18px; height: 18px; }
  .category-popover { top: 52px; left: 42px; }
}
</style>