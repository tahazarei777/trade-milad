<template>
  <div ref="root" class="indicator-manager" dir="rtl">
    <details ref="menu" class="indicator-menu">
      <summary
        title="مدیریت اندیکاتورها"
        aria-label="مدیریت اندیکاتورها"
      >
        <span class="indicator-glyph" aria-hidden="true">ƒx</span>
        <span class="indicator-label">اندیکاتورها</span>
        <UiIcon name="down" :size="12" />
      </summary>

      <div class="indicator-popover" role="dialog" aria-label="اندیکاتورهای فعال">
        <header class="popover-heading" dir="rtl">
          <div>
            <strong>اندیکاتورها</strong>
            <small>افزودن و مدیریت مطالعات نمودار</small>
          </div>
          <button type="button" class="close-menu" aria-label="بستن" @click="closeMenu">
            <UiIcon name="close" :size="15" />
          </button>
        </header>

        <section class="indicator-group" dir="rtl">
          <div class="group-heading">
            <strong>شاخص قدرت نسبی</strong>
            <small>RSI · MOMENTUM</small>
          </div>
          <RsiIndicator :candles="candles" :revision="revision" :timeframe="timeframe" />
        </section>

        <section class="indicator-group" dir="rtl">
          <div class="group-heading">
            <strong>میانگین متحرک</strong>
            <small>TRIPLE SMA · TREND</small>
          </div>
          <TripleSmaIndicator :candles="candles" :revision="revision" :timeframe="timeframe" />
        </section>

        <footer dir="rtl">
          تنظیمات هر اندیکاتور با انتخاب چرخ‌دنده در کنار نام آن باز می‌شود.
        </footer>
      </div>
    </details>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import RsiIndicator from './RsiIndicator.vue'
import TripleSmaIndicator from './TripleSmaIndicator.vue'
import UiIcon from './UiIcon.vue'
import type { Candle } from '../types'

defineProps<{
  candles: Candle[]
  revision: number
  timeframe: string
}>()

const root = ref<HTMLElement | null>(null)
const menu = ref<HTMLDetailsElement | null>(null)

function closeMenu(): void {
  if (menu.value) menu.value.open = false
}

function closeOutside(event: PointerEvent): void {
  if (event.target instanceof Node && !root.value?.contains(event.target)) {
    closeMenu()
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeMenu()
}

onMounted(() => {
  window.addEventListener('pointerdown', closeOutside)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', closeOutside)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped>
.indicator-manager {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex: none;
}

.indicator-menu {
  position: relative;
  color: var(--tv-text-secondary);
  font-size: 12px;
}

.indicator-menu summary {
  list-style: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 33px;
  padding: 0 9px;
  border-radius: 4px;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

.indicator-menu summary::-webkit-details-marker {
  display: none;
}

.indicator-menu summary:hover,
.indicator-menu[open] summary {
  color: var(--tv-text-primary);
  background: var(--tv-bg-hover);
}

.indicator-glyph {
  color: var(--tv-text-primary);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -1px;
}

.indicator-menu[open] .indicator-glyph {
  color: var(--tv-accent);
}

.indicator-popover {
  position: absolute;
  z-index: 220;
  top: calc(100% + 5px);
  right: 0;
  width: min(360px, calc(100vw - 20px));
  max-height: min(72vh, 620px);
  overflow: auto;
  color: var(--tv-text-primary);
  background: var(--tv-surface);
  border: 1px solid var(--tv-border-color);
  border-radius: 5px;
  box-shadow: 0 5px 14px #05080e35;
}

.popover-heading {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 12px;
  background: var(--tv-surface);
  border-bottom: 1px solid var(--tv-hairline);
}

.popover-heading > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.popover-heading strong {
  font-size: 13px;
  font-weight: 600;
}

.popover-heading small {
  color: var(--tv-text-secondary);
  font-size: 10px;
}

.close-menu {
  display: grid;
  place-items: center;
  width: 25px;
  height: 25px;
  color: var(--tv-text-secondary);
  border-radius: 4px;
}

.close-menu:hover {
  color: var(--tv-text-primary);
  background: var(--tv-bg-hover);
}

.indicator-group {
  padding: 11px 12px;
  border-bottom: 1px solid var(--tv-hairline);
}

.group-heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 9px;
}

.group-heading strong {
  color: var(--tv-text-primary);
  font-size: 12px;
  font-weight: 550;
}

.group-heading small {
  color: var(--tv-text-secondary);
  font-size: 9px;
  letter-spacing: .35px;
}

.indicator-group :deep(.rsi-controls),
.indicator-group :deep(.sma-controls) {
  width: 100%;
}

.indicator-group :deep(.rsi-list),
.indicator-group :deep(.sma-list) {
  width: 100%;
  gap: 6px;
}

.indicator-group :deep(.rsi-chip),
.indicator-group :deep(.sma-chip) {
  background: transparent;
  border-radius: 4px;
}

.indicator-group :deep(.rsi-chip button),
.indicator-group :deep(.sma-chip button) {
  height: 27px;
}

.indicator-group :deep(.add-rsi),
.indicator-group :deep(.add-sma) {
  height: 27px;
  color: var(--tv-text-secondary);
  background: var(--tv-bg-hover);
  border-color: transparent;
  border-radius: 4px;
}

.indicator-group :deep(.add-rsi:hover),
.indicator-group :deep(.add-sma:hover) {
  color: var(--tv-accent);
}

.indicator-popover footer {
  padding: 9px 12px;
  color: var(--tv-text-secondary);
  font-size: 10px;
  line-height: 1.6;
}

@media (max-width: 590px) {
  .indicator-label {
    display: none;
  }

  .indicator-popover {
    right: auto;
    left: 0;
  }
}
</style>
