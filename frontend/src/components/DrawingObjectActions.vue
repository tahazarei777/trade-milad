<template>
  <Teleport to="body">
    <section
      v-if="drawing && position"
      class="drawing-object-actions"
      :style="panelStyle"
      dir="rtl"
      role="toolbar"
      aria-label="عملیات شکل انتخاب‌شده"
      @pointerdown.stop
      @mousedown.stop
      @click.stop
      @contextmenu.prevent.stop
    >
      <div class="drawing-object-actions__header">
        <span class="drawing-object-actions__title">{{ title }}</span>
        <span v-if="drawing.locked" class="drawing-object-actions__locked">قفل‌شده</span>
      </div>

      <button type="button" class="drawing-object-actions__item danger" @click="emit('action', 'delete')">
        <UiIcon name="trash-2" :size="16" />
        <span>حذف</span>
      </button>

      <button type="button" class="drawing-object-actions__item" @click="emit('action', 'hide')">
        <UiIcon name="eye-off" :size="16" />
        <span>پنهان کردن</span>
      </button>

      <button type="button" class="drawing-object-actions__item" @click="emit('action', 'toggle-lock')">
        <UiIcon :name="drawing.locked ? 'unlock' : 'lock'" :size="16" />
        <span>{{ drawing.locked ? 'باز کردن قفل' : 'قفل کردن' }}</span>
      </button>

      <button type="button" class="drawing-object-actions__item" @click="emit('action', 'settings')">
        <UiIcon name="sliders-horizontal" :size="16" />
        <span>تنظیمات ظاهری</span>
      </button>
    </section>
  </Teleport>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import UiIcon from './UiIcon.vue'

interface DrawingObjectSummary {
  id: string
  kind: string
  locked?: boolean
}

const props = defineProps<{
  drawing: DrawingObjectSummary | null
  position: { x: number; y: number } | null
}>()

const emit = defineEmits<{
  (event: 'action', action: 'delete' | 'hide' | 'toggle-lock' | 'settings'): void
}>()

const title = computed(() => {
  const name = String(props.drawing?.kind ?? 'drawing').replace(/-/g, ' ')
  return name
})

const panelStyle = computed(() => {
  if (!props.position || typeof window === 'undefined') return {}

  const width = 196
  const height = 190
  const gap = 14
  let left = props.position.x + gap

  if (left + width > window.innerWidth - 8) {
    left = props.position.x - width - gap
  }

  left = Math.max(8, Math.min(left, window.innerWidth - width - 8))
  const top = Math.max(
    8,
    Math.min(props.position.y - height / 2, window.innerHeight - height - 8),
  )

  return {
    left: `${left}px`,
    top: `${top}px`,
  }
})
</script>

<style scoped>
.drawing-object-actions {
  position: fixed;
  z-index: 1400;
  width: 196px;
  box-sizing: border-box;
  padding: 6px;
  color: #d7deeb;
  background: #171d29;
  border: 1px solid #3a465b;
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, .42);
  font-size: 12px;
  user-select: none;
}
.drawing-object-actions__header {
  min-height: 27px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 7px 5px;
  margin-bottom: 4px;
  border-bottom: 1px solid #303a4b;
}
.drawing-object-actions__title {
  min-width: 0;
  overflow: hidden;
  color: #94a3b8;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-transform: capitalize;
}
.drawing-object-actions__locked {
  flex: none;
  color: #e8b94a;
  font-size: 10px;
}
.drawing-object-actions__item {
  width: 100%;
  min-height: 34px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 9px;
  color: #d1d9e7;
  background: transparent;
  border: 0;
  border-radius: 5px;
  cursor: pointer;
  text-align: right;
  font: inherit;
}
.drawing-object-actions__item:hover {
  color: #fff;
  background: #283448;
}
.drawing-object-actions__item.danger {
  color: #f27883;
}
.drawing-object-actions__item.danger:hover {
  color: #ff9aa2;
  background: rgba(210, 61, 76, .13);
}
</style>
