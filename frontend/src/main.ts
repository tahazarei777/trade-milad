import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import { loadDatabaseSettings, settingsLoadError } from './services/chart-settings.service'
import { migrateLegacySettings } from './services/legacy-settings-import'
import './style.css'

const app = createApp(App)
app.use(createPinia())
app.use(router)
async function start() {
  try {
    await loadDatabaseSettings()
    await migrateLegacySettings()
  } catch (error) {
    settingsLoadError.value = 'خواندن یا انتقال تنظیمات به پایگاه داده کامل نشد.'
    console.error('[settings]', error)
  }
  app.mount('#app')
}
void start()
