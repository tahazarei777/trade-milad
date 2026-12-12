<template>
  <main class="github-sync" dir="rtl">
    <div class="sync-content">
      <RouterLink to="/">← بازگشت به نمودار</RouterLink>
      <h1>همگام‌سازی GitHub</h1>
      <form @submit.prevent="save">
        <fieldset :disabled="busy || !status">
          <label>مالک مخزن<input v-model.trim="form.github_owner" dir="ltr" autocomplete="off"></label>
          <label>مخزن خصوصی<input v-model.trim="form.github_repo" dir="ltr" autocomplete="off"></label>
          <label>شاخه<input v-model.trim="form.github_branch" dir="ltr" required></label>
          <label>مسیر پایگاه داده<input v-model.trim="form.github_db_path" dir="ltr" required></label>
          <label>
            توکن GitHub
            <input v-model.trim="form.github_token" type="password" dir="ltr" autocomplete="new-password"
                   :placeholder="status?.token_configured ? 'توکن ذخیره شده است' : ''">
          </label>
          <label class="sync-checkbox"><input v-model="form.sync_enabled" type="checkbox"> همگام‌سازی خودکار</label>
          <div class="sync-actions">
            <button type="submit">ذخیره تنظیمات</button>
            <button type="button" @click="run(() => testGitHub(form))">آزمایش اتصال</button>
          </div>
        </fieldset>
      </form>

      <dl v-if="status">
        <dt>آخرین دریافت</dt><dd>{{ formatDate(status.last_pull) }}</dd>
        <dt>آخرین ارسال</dt><dd>{{ formatDate(status.last_push) }}</dd>
        <dt>صف ارسال</dt><dd>{{ queueLabels[status.queue.status] }}</dd>
        <dt v-if="status.queue.retry_at && status.enabled">تلاش بعدی</dt>
        <dd v-if="status.queue.retry_at && status.enabled">{{ formatDate(status.queue.retry_at) }}</dd>
        <dt v-if="status.error">خطا</dt><dd v-if="status.error">{{ status.error }}</dd>
      </dl>
      <div class="sync-actions">
        <button type="button" :disabled="busy || !status?.token_configured" @click="pull">دریافت از GitHub</button>
        <button type="button" :disabled="busy || !status?.token_configured" @click="run(pushGitHub)">ارسال به GitHub</button>
      </div>
      <div v-if="status?.backups.length" class="sync-actions sync-backup">
        <label>
          پشتیبان محلی
          <select v-model="backup" :disabled="busy">
            <option value="">انتخاب پشتیبان</option>
            <option v-for="name in status.backups" :key="name" :value="name">{{ name }}</option>
          </select>
        </label>
        <button type="button" :disabled="busy || !backup" @click="restore">بازیابی پشتیبان</button>
      </div>
      <p v-if="message" role="status">{{ message }}</p>
    </div>
  </main>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import {
  type GitHubStatus, githubStatus, pullGitHub, pushGitHub, restoreGitHubBackup, saveGitHubSettings, testGitHub,
} from '../services/github-sync.service'

const form = reactive({
  github_owner: '', github_repo: '', github_branch: 'main', github_db_path: 'trade.sqlite3',
  github_token: '', sync_enabled: false,
})
const status = ref<GitHubStatus>()
const busy = ref(false)
const message = ref('')
const backup = ref('')
const queueLabels: Record<GitHubStatus['queue']['status'], string> = {
  idle: 'خالی',
  pending: 'در انتظار ارسال',
  in_progress: 'در حال ارسال',
  completed: 'تأییدشده در GitHub',
  conflict: 'نیازمند بررسی',
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString('fa-IR') : '—'
}

async function refresh() {
  status.value = await githubStatus()
}

async function load() {
  try {
    await refresh()
    Object.assign(form, status.value?.settings)
  } catch (error) {
    message.value = error instanceof Error ? error.message : 'دریافت وضعیت همگام‌سازی ناموفق بود.'
  }
}

async function run(action: () => Promise<{ message: string }>) {
  if (busy.value) return
  busy.value = true
  try {
    message.value = (await action()).message
  } catch (error) {
    message.value = error instanceof Error ? error.message : 'درخواست همگام‌سازی ناموفق بود.'
  } finally {
    await refresh().catch(() => {})
    busy.value = false
  }
}

async function save() {
  await run(async () => {
    const saved = await saveGitHubSettings(form)
    form.github_token = ''
    if (form.sync_enabled) {
      const result = await pullGitHub({ automatic: true })
      if (result.changed) window.location.reload()
      return result
    }
    return saved
  })
}

async function pull() {
  if (!window.confirm('نسخه GitHub جایگزین داده محلی شود؟ از داده فعلی یک پشتیبان ساخته می‌شود.')) return
  await run(async () => {
    const result = await pullGitHub({ overwrite_local: true })
    if (result.changed) window.location.reload()
    return result
  })
}

async function restore() {
  if (!window.confirm('پشتیبان جایگزین داده محلی شود؟ از داده فعلی یک پشتیبان ساخته می‌شود و ارسال خودکار تا بررسی نسخه بازیابی‌شده متوقف می‌ماند.')) return
  await run(async () => {
    const result = await restoreGitHubBackup(backup.value)
    window.location.reload()
    return result
  })
}

onMounted(load)
</script>

<style scoped>
.github-sync { position: fixed; inset: 0; z-index: 1001; overflow: auto; background: var(--tv-bg-primary); color: var(--tv-text-primary); }
.sync-content { max-width: 560px; margin: 0 auto; padding: 24px 16px; }
h1 { margin: 20px 0 14px; font-size: 20px; }
fieldset, label { display: grid; gap: 6px; }
fieldset { gap: 12px; }
input:not([type=checkbox]), select, button {
  padding: 7px 10px;
  background: var(--tv-bg-secondary);
  color: var(--tv-text-primary);
  border: 1px solid var(--tv-border-color);
  border-radius: 4px;
  font: inherit;
}
button { cursor: pointer; }
button:disabled { opacity: .5; cursor: default; }
.sync-checkbox, .sync-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sync-backup, p { margin-top: 12px; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 16px 0; }
dd { margin: 0; overflow-wrap: anywhere; }
</style>
