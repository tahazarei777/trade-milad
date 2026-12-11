<template>
  <main class="workspace" :class="{ focused }" @keydown.esc="leaveFocus">
    <TopNavbar v-model:grid="appearance.gridVisible" v-model:volume="volume" v-model:chart-style="chartStyle"
               v-model:heatmap="heatmap" :focused="focused" :can-export="!!chartView?.candle"
               :replaying="!!chartView?.replaying"
               :can-replay="!!chartView?.canReplay" :indicator-feed="chartView?.indicatorFeed"
               @replay="chartView?.toggleReplay()"
               @toggle-focus="toggleFocus" @snapshot="chartView?.downloadSnapshot()">
      <ChartAppearanceSettings v-model="appearance"/>
    </TopNavbar>
    <div class="workspace-body">
      <LeftToolbar v-show="!focused && (!compact || toolsOpen)" :inert="drawerOpen"/>
      <ChartView ref="chartView" v-model:appearance="appearance" :volume="volume" :chart-style="chartStyle"
                 :heatmap="heatmap" :inert="drawerOpen"/>
      <button v-if="drawerOpen" class="drawer-shade" type="button" aria-label="بستن پنل بازار" @click="panel = null"/>
      <RightSidebar v-show="panel && !focused" :panel="panel || 'watchlist'" :visible="!!panel && !focused"
                    :bar="chartView?.candle" :identity="chartView?.identity" @close="panel = null"
                    @select="compact && (panel = null)"/>
    </div>
    <nav v-show="!focused" class="panel-rail" aria-label="پنل‌های نمودار">
      <button class="mobile-only" type="button" :class="{ selected: !panel && !toolsOpen }"
              @click="panel = null; toolsOpen = false">
        <UiIcon name="candles"/>
        <span>نمودار</span>
      </button>
      <button class="mobile-only" type="button" :class="{ selected: toolsOpen && !panel }"
              :aria-pressed="toolsOpen && !panel" @click="panel = null; toolsOpen = !toolsOpen">
        <UiIcon name="brush"/>
        <span>رسم</span>
      </button>
      <button v-for="item in panels" :key="item.key" type="button" :title="item.label" :aria-label="item.label"
              :aria-expanded="panel === item.key" :class="{selected: panel === item.key}"
              @click="togglePanel(item.key)">
        <UiIcon :name="item.icon" :size="22"/>
        <span>{{ item.short }}</span>
      </button>
    </nav>
    <div v-if="settingsLoadError || unsavedSettings.size" class="settings-error" role="alert" dir="rtl">
      {{ settingsLoadError || 'تغییرات هنوز در پایگاه داده ذخیره نشده‌اند.' }}
      <button type="button" @click="retrySettings">تلاش مجدد</button>
    </div>
    <PluginNotificationHost/>
    <TradingJournal
        v-if="journalOpen"
        @close="closeJournal"
    />
    <RouterView v-if="$route.name === 'github-sync'" />
    <ToastContainer />
  </main>
</template>

<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref, watch} from 'vue'
import TopNavbar from './components/TopNavbar.vue'
import LeftToolbar from './components/LeftToolbar.vue'
import ChartView from './views/ChartView.vue'
import RightSidebar from './components/RightSidebar.vue'
import ChartAppearanceSettings from './components/ChartAppearanceSettings.vue'
import PluginNotificationHost from './components/PluginNotificationHost.vue'
import UiIcon from './components/UiIcon.vue'
import {useMarketStore} from './stores/market_store'
import {formatPrice} from './market_display'
import {
  type ChartAppearanceSettings as Appearance,
  type ChartStyle,
  DEFAULT_CHART_APPEARANCE
} from './types/chart-settings'
import {
  autosaveChartSettings,
  databaseSetting,
  retrySettings,
  settingsLoadError,
  unsavedSettings
} from './services/chart-settings.service'
import type {WorkspacePanel} from './types'
import TradingJournal from "./views/TradingJournal.vue";
import ToastContainer from "./components/common/ToastContainer.vue";

const market = useMarketStore()
const breakpoint = window.matchMedia('(max-width: 850px)')
const compact = ref(breakpoint.matches)
const panels = [
  {key: 'watchlist', icon: 'watchlist', label: 'دیده‌بان بازار', short: 'دیده‌بان'},
  {key: 'book', icon: 'book', label: 'دفتر سفارشات', short: 'سفارشات'},
  {key: 'data', icon: 'data', label: 'پنجره داده‌ها', short: 'داده‌ها'},
] as const
const panel = ref<WorkspacePanel | null>(compact.value ? null : 'watchlist')
const toolsOpen = ref(false)
const focused = ref(false)
const drawerOpen = computed(() => compact.value && !!panel.value && !focused.value)

interface WorkspaceSettings {
  symbol: string;
  timeframe: string;
  volume: boolean;
  chartStyle: ChartStyle;
  heatmap: boolean
}

const workspace = databaseSetting<WorkspaceSettings>('workspace:chart')
if (workspace?.symbol) market.symbol = workspace.symbol
if (workspace?.timeframe) market.timeframe = workspace.timeframe
const volume = ref(workspace?.volume ?? true)
const chartStyle = ref<ChartStyle>(workspace?.chartStyle ?? 'candles')
const heatmap = ref(workspace?.heatmap ?? false)
const chartView = ref<InstanceType<typeof ChartView> | null>(null)
const settingsKey = 'chart:appearance'
const appearance = ref<Appearance>({...DEFAULT_CHART_APPEARANCE, ...databaseSetting<Appearance>(settingsKey)})
const journalOpen = ref(false)

function openJournal() {
  journalOpen.value = true
}

function closeJournal() {
  journalOpen.value = false
}

function adapt(event: MediaQueryListEvent) {
  compact.value = event.matches
  panel.value = event.matches ? null : 'watchlist'
  toolsOpen.value = false
}

function togglePanel(key: WorkspacePanel) {
  panel.value = panel.value === key ? null : key
}

function toggleFocus() {
  focused.value = !focused.value
}

function leaveFocus() {
  if (drawerOpen.value) panel.value = null
  else focused.value = false
}

watch(() => [market.symbol, market.livePrice] as const, ([symbol, tick]) => {
  document.title = (tick && tick.symbol === symbol ? symbol + ' ' + formatPrice(tick.price) : symbol) + ' | TradeMilad'
}, {immediate: true})
watch(appearance, settings => autosaveChartSettings(settingsKey, {...settings}), {deep: true})
watch(() => ({
  symbol: market.symbol,
  timeframe: market.timeframe,
  volume: volume.value,
  chartStyle: chartStyle.value,
  heatmap: heatmap.value,
}), settings => autosaveChartSettings('workspace:chart', settings))
onMounted(() => {
  breakpoint.addEventListener('change', adapt)
  window.addEventListener('trade:open-journal', openJournal)
})

onBeforeUnmount(() => {
  breakpoint.removeEventListener('change', adapt)
  window.removeEventListener('trade:open-journal', openJournal)
})
</script>

<style scoped>
.settings-error {
  position: fixed;
  z-index: 501;
  bottom: 56px;
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: 94vw;
  padding: 8px 12px;
  border: 1px solid var(--tv-border-color);
  border-radius: 5px;
  background: var(--tv-surface);
  font-size: 12px;
}

.settings-error button {
  color: var(--tv-accent);
  margin-inline-start: 8px;
}

.workspace {
  display: grid;
  grid-template: var(--tv-header-height) minmax(0, 1fr) / minmax(0, 1fr) var(--tv-rail-width);
  gap: 3px;
  background: var(--tv-separator);
  width: 100%;
  height: 100%;
  height: 100dvh;
}

.workspace.focused {
  grid-template-columns: minmax(0, 1fr);
}

.workspace :deep(.topbar) {
  grid-column: 1 / -1;
}

.workspace-body {
  display: flex;
  position: relative;
  min-height: 0;
  min-width: 0;
  gap: 3px;
}

.drawer-shade {
  position: absolute;
  inset: 0;
  z-index: 115;
  background: #05070f80;
}

.panel-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 6px 0;
  background: var(--tv-bg-secondary);
  border-radius: 3px;
}

.panel-rail button {
  position: relative;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  color: var(--tv-text-primary);
  border-radius: 5px;
}

.panel-rail button:hover {
  background: var(--tv-bg-hover);
}

.panel-rail button.selected {
  color: var(--tv-accent);
  background: var(--tv-selected);
}

.panel-rail span, .panel-rail .mobile-only {
  display: none;
}

@media (max-width: 850px) {
  .workspace {
    grid-template: var(--tv-header-height) minmax(0, 1fr) auto / minmax(0, 1fr);
  }

  .panel-rail {
    flex-direction: row;
    gap: 0;
    justify-content: space-around;
    padding: 1px 3px max(2px, env(safe-area-inset-bottom));
    border-radius: 0;
  }

  .panel-rail button, .panel-rail .mobile-only {
    display: flex;
    flex: 1;
    justify-content: center;
    align-items: center;
    flex-direction: column;
    gap: 2px;
    height: 44px;
  }

  .panel-rail button.selected {
    background: transparent;
  }

  .panel-rail span {
    display: block;
    font-size: 10px;
    line-height: 1.3;
  }
}
</style>
