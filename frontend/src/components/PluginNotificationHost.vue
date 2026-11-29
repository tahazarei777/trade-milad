<template>
  <div class="plugin-notifications" aria-live="polite" aria-relevant="additions">
    <TransitionGroup name="plugin-toast">
      <div
        v-for="notice in notices"
        :key="notice.id"
        class="plugin-toast"
        :class="`level-${notice.level}`"
        role="status"
      >
        <div class="toast-copy">
          <strong dir="auto">{{ notice.title }}</strong>
          <span dir="auto">{{ notice.message }}</span>
        </div>
        <button type="button" aria-label="بستن اعلان" @click="dismiss(notice.id)">×</button>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

type NoticeLevel = 'info' | 'success' | 'warning' | 'error'
interface Notice {
  id: number
  title: string
  message: string
  level: NoticeLevel
}

const notices = ref<Notice[]>([])
const timers = new Map<number, number>()
let nextId = 1

function dismiss(id: number): void {
  const timer = timers.get(id)
  if (timer !== undefined) window.clearTimeout(timer)
  timers.delete(id)
  notices.value = notices.value.filter(item => item.id !== id)
}

function onPluginNotification(event: Event): void {
  const customEvent = event as CustomEvent<Partial<Notice>>
  const detail = customEvent.detail || {}
  if (typeof detail.title !== 'string' || typeof detail.message !== 'string') return

  const id = nextId++
  const allowedLevels: NoticeLevel[] = ['info', 'success', 'warning', 'error']
  const level = allowedLevels.includes(detail.level as NoticeLevel)
    ? detail.level as NoticeLevel
    : 'info'

  notices.value = [...notices.value, {
    id,
    title: detail.title,
    message: detail.message,
    level,
  }].slice(-5)

  timers.set(id, window.setTimeout(() => dismiss(id), 6500))
}

onMounted(() => window.addEventListener('trade:plugin-notification', onPluginNotification))
onBeforeUnmount(() => {
  window.removeEventListener('trade:plugin-notification', onPluginNotification)
  for (const timer of timers.values()) window.clearTimeout(timer)
  timers.clear()
})
</script>

<style scoped>
.plugin-notifications {
  position: fixed;
  top: 70px;
  right: 16px;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(360px, calc(100vw - 32px));
  pointer-events: none;
}
.plugin-toast {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid #394150;
  border-left: 3px solid #64748b;
  border-radius: 7px;
  color: var(--tv-text-primary);
  background: var(--tv-surface);
  box-shadow: 0 8px 28px rgba(0, 0, 0, .28);
  pointer-events: auto;
}
.level-info { border-left-color: var(--tv-accent); }
.level-success { border-left-color: var(--tv-up-color); }
.level-warning { border-left-color: #f0b90b; }
.level-error { border-left-color: #f23645; }
.toast-copy { display: flex; flex: 1; flex-direction: column; gap: 4px; min-width: 0; }
.toast-copy strong { font-size: 13px; }
.toast-copy span { color: #aeb4c0; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.plugin-toast button { border: 0; background: transparent; color: #aeb4c0; cursor: pointer; font-size: 20px; line-height: 1; }
.plugin-toast-enter-active, .plugin-toast-leave-active { transition: opacity .18s ease, transform .18s ease; }
.plugin-toast-enter-from, .plugin-toast-leave-to { opacity: 0; transform: translateX(12px); }
</style>
