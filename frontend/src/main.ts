
import { createApp } from 'vue'
import { createPinia } from 'pinia'

import PrimeVue from 'primevue/config'
import Aura from '@primeuix/themes/aura'

import App from './App.vue'
import router from './router'
import { loadDatabaseSettings, settingsLoadError } from './services/chart-settings.service'
import { migrateLegacySettings } from './services/legacy-settings-import'
import { pullGitHubOnStartup, pushGitHubOnExit } from './services/github-sync.service'
import { useToast, type ToastType } from './composables/useToast'
import './style.css'

const app = createApp(App)
app.use(PrimeVue, {
  theme: {
    preset: Aura,
    options: {
      darkModeSelector: '.dark',
      cssLayer: {
        name: 'primevue',
        order: 'theme, base, primevue, utilities',
      },
    },
  },
})

app.use(createPinia())
app.use(router)

async function start() {
  let syncNotice: { message: string; type: ToastType } | undefined
  try {
    const result = await pullGitHubOnStartup()
    if (result) syncNotice = { message: result.message, type: 'success' }
  } catch (error) {
    syncNotice = {
      message: error instanceof Error ? error.message : 'همگام‌سازی GitHub ناموفق بود.',
      type: 'warning',
    }
  }
  try {
    await loadDatabaseSettings()
    await migrateLegacySettings()
  } catch (error) {
    settingsLoadError.value = 'خواندن یا انتقال تنظیمات به پایگاه داده کامل نشد.'
    console.error('[settings]', error)
  }

  app.mount('#app')
  window.addEventListener('pagehide', pushGitHubOnExit)
  if (syncNotice) useToast().show(syncNotice.message, syncNotice.type)
}

void start()
