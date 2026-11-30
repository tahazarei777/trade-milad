<template>
  <Teleport to="body">
    <div
        v-if="drawing && position"
        ref="rootEl"
        class="drawing-actions"
        :style="panelStyle"
        role="toolbar"
        dir="rtl"
        aria-label="عملیات شکل انتخاب‌شده"
        @pointerdown.stop
        @mousedown.stop
        @click.stop
        @contextmenu.prevent.stop
    >
      <button
          v-for="action in actions"
          :key="action.id"
          type="button"
          class="drawing-actions__btn"
          :class="{ danger: action.danger }"
          :title="action.label"
          :aria-label="action.label"
          @click="emit('action', action.id)"
      >
        <UiIcon :name="action.icon" :size="16"/>
      </button>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import {computed, nextTick, reactive, ref, watch} from 'vue'
import UiIcon from './UiIcon.vue'

interface DrawingObjectSummary {
  id: string
  kind: string
  locked?: boolean
}

type ActionId = 'delete' | 'hide' | 'toggle-lock' | 'settings'
type ActionIcon = 'trash' | 'eyeOff' | 'lock' | 'unlock' | 'settings'

interface ActionItem {
  id: ActionId
  label: string
  icon: ActionIcon
  danger?: boolean
}

const props = defineProps<{
  drawing: DrawingObjectSummary | null
  position: { x: number; y: number } | null
}>()

const emit = defineEmits<{
  (event: 'action', action: ActionId): void
}>()

const GAP = 8
const SHIFT_X = 130
const SHIFT_Y = 60
const VIEWPORT_MARGIN = 8

const rootEl = ref<HTMLElement | null>(null)
const size = reactive({width: 140, height: 38})

const actions = computed<ActionItem[]>(() => [
  {id: 'delete', label: 'حذف', icon: 'trash', danger: true},
  {id: 'hide', label: 'پنهان کردن', icon: 'eyeOff'},
  {
    id: 'toggle-lock',
    label: props.drawing?.locked ? 'باز کردن قفل' : 'قفل کردن',
    icon: props.drawing?.locked ? 'unlock' : 'lock',
  },
  {id: 'settings', label: 'تنظیمات ظاهری', icon: 'settings'},
])

watch(
    () => [props.position, props.drawing],
    async () => {
      await nextTick()
      if (!rootEl.value) return
      const rect = rootEl.value.getBoundingClientRect()
      size.width = rect.width
      size.height = rect.height
    },
    {flush: 'post', immediate: true},
)

const panelStyle = computed(() => {
  if (!props.position || typeof window === 'undefined') return {}

  const {x, y} = props.position

  // بالا-چپ نقطه، با فاصله از آن (بیرون از شکل)
  let left = x - size.width - GAP - SHIFT_X
  let top = y - size.height - GAP - SHIFT_Y

  // اگر از لبه‌ها بیرون زد، داخل صفحه نگه داشته شود
  const maxLeft = window.innerWidth - size.width - VIEWPORT_MARGIN
  const maxTop = window.innerHeight - size.height - VIEWPORT_MARGIN

  left = Math.max(VIEWPORT_MARGIN, Math.min(left, maxLeft))
  top = Math.max(VIEWPORT_MARGIN, Math.min(top, maxTop))

  return {left: `${left}px`, top: `${top}px`}
})
</script>

<style scoped>
.drawing-actions {
  position: fixed;
  z-index: 1400;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  box-sizing: border-box;
  background: #171d29;
  border: 1px solid #3a465b;
  border-radius: 6px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .4);
  user-select: none;
}

.drawing-actions__btn {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  padding: 0;
  color: #d1d9e7;
  background: transparent;
  border: 0;
  border-radius: 4px;
  cursor: pointer;
}

.drawing-actions__btn:hover {
  color: #fff;
  background: #283448;
}

.drawing-actions__btn.danger {
  color: #f27883;
}

.drawing-actions__btn.danger:hover {
  color: #ff9aa2;
  background: rgba(210, 61, 76, .13);
}
</style>