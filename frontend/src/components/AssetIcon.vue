<template>
  <span class="asset-icon" :style="{ backgroundColor: asset.color }" aria-hidden="true">
    <svg v-if="ticker === 'ETH'" viewBox="0 0 24 24" fill="currentColor"><path d="m12 1 6.5 11L12 16l-6.5-4z" /><path opacity=".7" d="m5.5 13.5 6.5 4 6.5-4L12 23z" /></svg>
    <svg v-else-if="ticker === 'SOL'" viewBox="0 0 24 24" fill="currentColor"><path d="m6 5 15 0-3 3H3zm-3 5.5h15l3 3H6zM6 16h15l-3 3H3z" /></svg>
    <svg v-else-if="ticker === 'BNB'" viewBox="0 0 24 24" fill="currentColor"><path d="m12 2 5.5 5.5-2 2L12 6l-3.5 3.5-2-2zm0 20-5.5-5.5 2-2L12 18l3.5-3.5 2 2zM2 12l3-3 3 3-3 3zm7 0 3-3 3 3-3 3zm7 0 3-3 3 3-3 3z" /></svg>
    <svg v-else-if="ticker === 'XRP'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 5 5.5 5a5 5 0 0 0 7 0L21 5M3 19l5.5-5a5 5 0 0 1 7 0l5.5 5"/></svg>
    <span v-else>{{ asset.glyph }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { assetInfo } from '../market_display'

const props = defineProps<{ ticker: string }>()
const asset = computed(() => assetInfo(props.ticker))
</script>

<style scoped>
.asset-icon { width: 1.65em; height: 1.65em; flex: none; display: inline-grid; place-items: center; border-radius: 50%; color: white; font: 700 16px/1 Roboto, "Segoe UI", sans-serif; }
.asset-icon svg { width: 76%; height: 76%; }
</style>
