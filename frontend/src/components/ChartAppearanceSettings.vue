<template>
  <div class="chart-settings" dir="rtl">
    <button class="settings-trigger" type="button" title="تنظیمات چارت" aria-label="تنظیمات چارت" @click="openDialog">⚙</button>
    <div v-if="open" class="backdrop" @pointerdown.self="cancel">
      <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="chart-settings-title">
        <header>
          <div><strong id="chart-settings-title">تنظیمات چارت</strong><small>Chart appearance and scales</small></div>
          <button class="close" type="button" @click="cancel">×</button>
        </header>
        <nav class="tabs">
          <button v-for="tab in tabs" :key="tab.id" type="button" :class="{ active: activeTab === tab.id }" @click="activeTab = tab.id">{{ tab.label }}</button>
        </nav>
        <div class="content">
          <template v-if="activeTab === 'canvas'">
            <h4>Canvas</h4>
            <label class="row">Background <input v-model="draft.backgroundColor" type="color"></label>
            <label class="row">Text color <input v-model="draft.textColor" type="color"></label>
            <label class="row">Grid color <input v-model="draft.gridColor" type="color"></label>
            <label class="row">Show grid <input v-model="draft.gridVisible" type="checkbox"></label>
          </template>
          <template v-else-if="activeTab === 'candles'">
            <h4>Symbol and candles</h4>
            <label class="row">Bull candle <input v-model="draft.upColor" type="color"></label>
            <label class="row">Bear candle <input v-model="draft.downColor" type="color"></label>
          </template>
          <template v-else-if="activeTab === 'scales'">
            <h4>Price scale</h4>
            <label class="row">Scale mode
              <select v-model="draft.priceScaleMode">
                <option value="normal">Regular</option><option value="logarithmic">Logarithmic</option>
                <option value="percentage">Percentage</option><option value="indexedTo100">Indexed to 100</option>
              </select>
            </label>
            <h4>Time scale</h4>
            <label class="row">Right offset <input v-model.number="draft.rightOffset" type="number" min="0" max="100" step="1"></label>
            <label class="row">Bar spacing <input v-model.number="draft.barSpacing" type="number" min="0.5" max="50" step="0.5"></label>
            <label class="row">Show time <input v-model="draft.timeVisible" type="checkbox"></label>
            <label class="row">Show seconds <input v-model="draft.secondsVisible" type="checkbox"></label>
          </template>
          <template v-else>
            <h4>Crosshair</h4>
            <label class="row">Mode
              <select v-model="draft.crosshairMode"><option value="normal">Normal</option><option value="magnet">Magnet</option><option value="hidden">Hidden</option></select>
            </label>
            <label class="row">Crosshair color <input v-model="draft.crosshairColor" type="color"></label>
          </template>
        </div>
        <footer>
          <button class="reset" type="button" @click="reset">Defaults</button><span></span>
          <button class="cancel" type="button" @click="cancel">Cancel</button>
          <button class="apply" type="button" @click="apply">Apply</button>
        </footer>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from "vue"
import { DEFAULT_CHART_APPEARANCE, type ChartAppearanceSettings } from "../types/chart-settings"

const props = defineProps<{ modelValue: ChartAppearanceSettings }>()
const emit = defineEmits<{ (event: "update:modelValue", value: ChartAppearanceSettings): void }>()
const tabs = [
  { id: "canvas", label: "Canvas" },
  { id: "candles", label: "Symbol" },
  { id: "scales", label: "Scales" },
  { id: "crosshair", label: "Crosshair" },
] as const
const open = ref(false)
const activeTab = ref<(typeof tabs)[number]["id"]>("canvas")
const draft = reactive<ChartAppearanceSettings>({ ...DEFAULT_CHART_APPEARANCE })
let snapshot = ""

watch(() => props.modelValue, value => Object.assign(draft, value), { deep: true, immediate: true })
function openDialog() { snapshot = JSON.stringify(draft); open.value = true }
function cancel() {
  if (snapshot) Object.assign(draft, JSON.parse(snapshot) as ChartAppearanceSettings)
  open.value = false
}
function reset() { Object.assign(draft, DEFAULT_CHART_APPEARANCE) }
function apply() {
  const next = { ...draft }
  emit("update:modelValue", next)
  open.value = false
}
</script>

<style scoped>
.chart-settings{display:inline-flex;flex:none;align-items:center}.settings-trigger{display:grid;place-items:center;width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:4px;color:var(--tv-text-secondary);font-size:17px;line-height:1}.settings-trigger:hover{color:var(--tv-text-primary);background:var(--tv-bg-hover);border-color:var(--tv-border-color)}.settings-trigger:focus-visible{outline:2px solid var(--tv-accent);outline-offset:-2px}
.backdrop{position:fixed;inset:0;z-index:650;display:grid;place-items:center;padding:16px;background:#05080db8}.dialog{width:min(420px,100%);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;color:#d1d4dc;background:#191f2b;border:1px solid #394354;border-radius:9px;box-shadow:0 18px 55px #0009;direction:ltr}
header{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #303746}header div{display:flex;flex-direction:column;gap:3px}header strong{font-size:14px}header small{color:#8995a8;font-size:11px}.close{font-size:22px;color:#aab4c4}
.tabs{display:flex;padding:0 12px;border-bottom:1px solid #303746}.tabs button{padding:11px 12px;color:#929db0;font-size:12px;border-bottom:2px solid transparent}.tabs button.active{color:#fff;border-bottom-color:#2962ff}
.content{overflow:auto;padding:12px 16px}.content h4{margin:8px 0;padding-bottom:7px;color:#aab6c8;font-size:10px;text-transform:uppercase;border-bottom:1px solid #303746}.row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:39px;color:#c3cada;font-size:12px}.row input[type=color]{width:40px;height:26px;padding:2px;background:#10141c;border:1px solid #394354;border-radius:4px}.row input[type=checkbox]{accent-color:#2962ff}.row input[type=number],.row select{width:150px;min-height:28px;padding:4px 7px;color:#e2e8f0;background:#10141c;border:1px solid #394354;border-radius:4px;font-size:11px}
footer{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid #303746}footer span{flex:1}footer button{padding:7px 13px;border-radius:5px;font-size:11px}.reset,.cancel{color:#c3cada;border:1px solid #465267}.apply{color:#fff;background:#2962ff}
</style>
