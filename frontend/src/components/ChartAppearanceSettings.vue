<template>
  <div class="chart-settings" dir="rtl">
    <button class="icon-btn settings-trigger" type="button" title="تنظیمات نمودار" aria-label="تنظیمات نمودار" @click="openDialog"><UiIcon name="gear" :size="20" /></button>
    <Teleport to="body">
      <dialog ref="dialog" class="dialog" dir="rtl" aria-labelledby="chart-settings-title" @click.self="cancel">
        <header>
          <div><strong id="chart-settings-title">تنظیمات نمودار</strong></div>
          <button class="close" aria-label="بستن تنظیمات" type="button" @click="cancel">×</button>
        </header>
        <nav class="tabs">
          <button v-for="tab in tabs" :key="tab.id" type="button" :class="{ active: activeTab === tab.id }" @click="activeTab = tab.id">{{ tab.label }}</button>
        </nav>
        <div class="content">
          <template v-if="activeTab === 'canvas'">
            <label class="row">رنگ پس‌زمینه <input v-model="draft.backgroundColor" type="color"></label>
            <label class="row">رنگ نوشته‌ها <input v-model="draft.textColor" type="color"></label>
            <label class="row">رنگ شبکه <input v-model="draft.gridColor" type="color"></label>
            <label class="row">نمایش شبکه <input v-model="draft.gridVisible" type="checkbox"></label>
          </template>
          <template v-else-if="activeTab === 'candles'">
            <label class="row">کندل صعودی <input v-model="draft.upColor" type="color"></label>
            <label class="row">کندل نزولی <input v-model="draft.downColor" type="color"></label>
          </template>
          <template v-else-if="activeTab === 'scales'">
            <h4>محور قیمت</h4>
            <label class="row">نوع مقیاس
              <select v-model="draft.priceScaleMode">
                <option value="normal">معمولی</option><option value="logarithmic">لگاریتمی</option>
                <option value="percentage">درصدی</option><option value="indexedTo100">بر مبنای ۱۰۰</option>
              </select>
            </label>
            <h4>محور زمان</h4>
            <label class="row">فاصله از محور قیمت <input v-model.number="draft.rightOffset" type="number" min="0" max="100" step="1"></label>
            <label class="row">فاصله کندل‌ها <input v-model.number="draft.barSpacing" type="number" min="0.5" max="50" step="0.5"></label>
            <label class="row">نمایش ساعت <input v-model="draft.timeVisible" type="checkbox"></label>
            <label class="row">نمایش ثانیه <input v-model="draft.secondsVisible" type="checkbox"></label>
          </template>
          <template v-else>
            <label class="row">نوع نشانگر
              <select v-model="draft.crosshairMode"><option value="normal">معمولی</option><option value="magnet">آهنربایی</option><option value="hidden">پنهان</option></select>
            </label>
            <label class="row">رنگ نشانگر <input v-model="draft.crosshairColor" type="color"></label>
          </template>
        </div>
        <footer>
          <button class="reset" type="button" @click="reset">پیش‌فرض‌ها</button><span></span>
          <button class="cancel" type="button" @click="cancel">انصراف</button>
          <button class="apply" type="button" @click="apply">اعمال</button>
        </footer>
      </dialog>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import UiIcon from './UiIcon.vue'
import { reactive, ref } from "vue"
import { DEFAULT_CHART_APPEARANCE, type ChartAppearanceSettings } from "../types/chart-settings"

const props = defineProps<{ modelValue: ChartAppearanceSettings }>()
const emit = defineEmits<{ (event: "update:modelValue", value: ChartAppearanceSettings): void }>()
const tabs = [
  { id: "canvas", label: "بوم" },
  { id: "candles", label: "نماد" },
  { id: "scales", label: "محورها" },
  { id: "crosshair", label: "نشانگر" },
] as const
const dialog = ref<HTMLDialogElement | null>(null)
const activeTab = ref<(typeof tabs)[number]["id"]>("canvas")
const draft = reactive<ChartAppearanceSettings>({ ...DEFAULT_CHART_APPEARANCE })

function openDialog() { Object.assign(draft, props.modelValue); dialog.value?.showModal() }
function cancel() {
  dialog.value?.close()
}
function reset() { Object.assign(draft, DEFAULT_CHART_APPEARANCE) }
function apply() {
  if (!Number.isFinite(draft.barSpacing) || !Number.isFinite(draft.rightOffset)) return
  const next = { ...draft, barSpacing: Math.min(50, Math.max(0.5, draft.barSpacing)), rightOffset: Math.min(100, Math.max(0, draft.rightOffset)) }
  emit("update:modelValue", next)
  dialog.value?.close()
}
</script>

<style scoped>
.chart-settings { display: inline-flex; }
.dialog { width: min(448px, calc(100vw - 24px)); padding: 0; max-height: 90dvh; margin: auto; background: var(--tv-surface); color: var(--tv-text-primary); border: 1px solid var(--tv-border-color); border-radius: 10px; box-shadow: 0 16px 52px #0007; }
.dialog[open] { display: flex; flex-direction: column; }
.dialog::backdrop { background: #090b1488; }
header, footer, .tabs, .row { display: flex; align-items: center; }
header { justify-content: space-between; padding: 15px 20px; }
header strong { font-size: 18px; } .close { line-height: 1; font-size: 24px; }
.tabs { padding: 0 12px; border-bottom: 1px solid var(--tv-border-color); }
.tabs button { padding: 9px 12px; border-bottom: 2px solid transparent; color: var(--tv-text-secondary); }
.tabs button.active { border-color: var(--tv-accent); color: var(--tv-text-primary); }
.content { overflow-y: auto; padding: 12px 20px; } .content h4 { color: var(--tv-text-secondary); font-size: 12px; margin: 8px 0; }
.row { min-height: 41px; justify-content: space-between; gap: 9px; font-size: 13px; }
.row input, .row select { color: inherit; background: var(--tv-bg-primary); border: 1px solid var(--tv-border-color); border-radius: 4px; accent-color: var(--tv-accent); }
.row input[type=number], .row select { width: 120px; padding: 4px 6px; } .row input[type=color] { width: 38px; height: 27px; padding: 2px; }
footer { gap: 7px; padding: 12px 20px; border-top: 1px solid var(--tv-border-color); }
footer span { flex: 1; } footer button { padding: 6px 14px; border: 1px solid var(--tv-border-color); border-radius: 5px; font-size: 12px; }
.apply { color: white; background: #2962ff; border-color: #2962ff; }
</style>
