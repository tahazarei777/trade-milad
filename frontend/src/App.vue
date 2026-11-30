<template>
  <main class="workspace" @keydown.esc="leaveFocus">
    <TopNavbar v-model:grid="grid" v-model:volume="volume" v-model:hollow="hollow"
      :focused="focused" :sidebar-open="sidebarOpen && !focused"
      @toggle-focus="toggleFocus" @toggle-sidebar="toggleSidebar" />
    <div class="workspace-body">
      <LeftToolbar v-show="!focused" :inert="drawerOpen" />
      <ChartView v-model:grid="grid" :volume="volume" :hollow="hollow" :inert="drawerOpen" />
      <button v-if="sidebarOpen && compact && !focused" class="drawer-shade"
        type="button" aria-label="بستن دیده‌بان بازار" @click="sidebarOpen = false" />
      <RightSidebar v-show="sidebarOpen && !focused" :visible="sidebarOpen && !focused" @close="sidebarOpen = false"
        @select="compact && (sidebarOpen = false)" />
    </div>
    <PluginNotificationHost />
  </main>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TopNavbar from './components/TopNavbar.vue'
import LeftToolbar from './components/LeftToolbar.vue'
import ChartView from './views/ChartView.vue'
import RightSidebar from './components/RightSidebar.vue'
import PluginNotificationHost from './components/PluginNotificationHost.vue'
import { useMarketStore } from './stores/market_store'
import { formatPrice } from './market_display'

const market = useMarketStore()
const breakpoint = window.matchMedia('(max-width: 850px)')
const compact = ref(breakpoint.matches)
const sidebarOpen = ref(!compact.value)
const focused = ref(false)
const drawerOpen = computed(() => compact.value && sidebarOpen.value && !focused.value)
const grid = ref(true)
const volume = ref(true)
const hollow = ref(false)

function adapt(event: MediaQueryListEvent) {
  compact.value = event.matches
  sidebarOpen.value = !event.matches
}
function toggleFocus() { focused.value = !focused.value }
function leaveFocus() {
  if (compact.value && sidebarOpen.value) sidebarOpen.value = false
  else focused.value = false
}
function toggleSidebar() {
  if (focused.value) {
    focused.value = false
    sidebarOpen.value = true
  } else {
    sidebarOpen.value = !sidebarOpen.value
  }
}
watch(() => [market.symbol, market.livePrice] as const, ([symbol, tick]) => {
  document.title = (tick && tick.symbol === symbol ? symbol + ' ' + formatPrice(tick.price) : symbol) + ' | TradeMilad'
}, { immediate: true })
onMounted(() => breakpoint.addEventListener('change', adapt))
onBeforeUnmount(() => breakpoint.removeEventListener('change', adapt))
</script>

<style scoped>
.workspace { width: 100%; height: 100%; height: 100dvh; display: flex; flex-direction: column; overflow: hidden; }
.workspace-body { display: flex; flex: 1; position: relative; min-height: 0; min-width: 0; }
.drawer-shade { position: absolute; inset: 0; z-index: 115; background: #070a11a8; }
</style>
