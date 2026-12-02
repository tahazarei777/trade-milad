
<template>
  <div class="toast-container" dir="rtl">
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="toast"
        :class="`toast-${toast.type}`"
      >
        <span class="toast-icon">
          {{ icons[toast.type] }}
        </span>

        <span class="toast-message">
          {{ toast.message }}
        </span>

        <button @click="remove(toast.id)" type="button">
          ×
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup lang="ts">
import {useToast} from "../../composables/useToast.ts";

const { toasts, remove } = useToast()

const icons = {
  success: '✓',
  error: '✕',
  warning: '⚠',
  info: 'ⓘ',
}
</script>

<style scoped>
.toast-container {
  position: fixed;
  top: 20px;
  left: 20px;
  z-index: 99999;
  display: flex;
  flex-direction: column;
  gap: 10px;
  pointer-events: none;
}

.toast {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 280px;
  max-width: 420px;
  padding: 14px 16px;
  border: 1px solid var(--tv-border-color);
  border-radius: 8px;
  background: var(--tv-bg-secondary);
  color: var(--tv-text-primary);
  box-shadow: 0 8px 30px #0005;
  pointer-events: auto;
}

.toast-icon {
  font-size: 19px;
  font-weight: bold;
}

.toast-message {
  flex: 1;
  font-size: 12px;
  line-height: 1.8;
}

.toast button {
  color: var(--tv-text-secondary);
  font-size: 20px;
}

.toast-success .toast-icon { color: #22c55e; }
.toast-error .toast-icon { color: #ef4444; }
.toast-warning .toast-icon { color: #eab308; }
.toast-info .toast-icon { color: #3b82f6; }

.toast-enter-active,
.toast-leave-active {
  transition: all 0.25s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateX(-30px);
}
</style>
