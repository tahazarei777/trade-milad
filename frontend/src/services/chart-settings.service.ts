import { ref, shallowReactive } from 'vue'

type Settings = Record<string, unknown>
interface ServerRow {
  setting_key: string
  schema_version: number
  settings: Settings
  updated_at: string
}

const API = '/api/chart-settings'
const rows = new Map<string, ServerRow>()
const writes = new Map<string, Promise<unknown>>()
const failedWrites = shallowReactive(new Map<string, Settings>())
export const settingsLoadError = ref('')
export const unsavedSettings = failedWrites
let loaded = false

function endpoint(key: string) { return API + '/' + encodeURIComponent(key) }

async function request(url: string, options: RequestInit = {}) {
  return fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12000), ...options })
}

export async function loadDatabaseSettings() {
  const response = await request(API)
  if (!response.ok) throw new Error('دریافت تنظیمات از پایگاه داده ناموفق بود.')
  const payload: { settings: ServerRow[] } = await response.json()
  for (const row of payload.settings) rows.set(row.setting_key, row)
  loaded = true
}

export function databaseSetting<T>(key: string): T | undefined {
  const value = rows.get(key)?.settings
  return value && structuredClone(value) as T
}

function inOrder<T>(key: string, operation: () => Promise<T>): Promise<T> {
  if (!loaded || settingsLoadError.value) return Promise.reject(new Error('ابتدا تنظیمات را از پایگاه داده دوباره دریافت کنید.'))
  const previous = writes.get(key) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(operation)
  writes.set(key, next)
  const cleanup = () => { if (writes.get(key) === next) writes.delete(key) }
  void next.then(cleanup, cleanup)
  return next
}

async function readRow(key: string) {
  const response = await request(endpoint(key))
  if (response.status === 404) { rows.delete(key); return undefined }
  if (!response.ok) throw new Error('خواندن تنظیمات از پایگاه داده ناموفق بود.')
  const row: ServerRow = await response.json()
  rows.set(key, row)
  return row
}

async function putRow(key: string, settings: Settings, version: number, headers: Record<string, string> = {}) {
  const response = await request(endpoint(key), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ schema_version: version, settings }),
  })
  if (response.status === 412) return undefined
  if (!response.ok) throw new Error(`ذخیره در پایگاه داده ناموفق بود (${response.status}).`)
  const row: ServerRow = await response.json()
  rows.set(key, row)
  return row
}

export function saveChartSettings(key: string, settings: Settings, version = 1) {
  // Snapshot reactive data before a later edit or an earlier request can change it.
  const snapshot: Settings = JSON.parse(JSON.stringify(settings))
  return inOrder(key, async () => {
    if (!await putRow(key, snapshot, version)) throw new Error('تنظیمات تغییر کرده است.')
  })
}

export function autosaveChartSettings(key: string, settings: Settings) {
  const snapshot: Settings = JSON.parse(JSON.stringify(settings))
  void saveChartSettings(key, snapshot).then(
    () => failedWrites.delete(key),
    () => failedWrites.set(key, snapshot),
  )
}

export function retrySettings() {
  if (settingsLoadError.value) { window.location.reload(); return }
  for (const [key, snapshot] of failedWrites) autosaveChartSettings(key, snapshot)
}

export function refreshSetting(key: string) {
  return inOrder(key, () => readRow(key))
}

// Apply a list edit to the latest server revision, including edits from other browsers.
export function updateSetting(key: string, change: (current?: Settings) => Settings, version = 1) {
  return inOrder(key, async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await readRow(key)
      const next = change(current?.settings)
      if (current && JSON.stringify(next) === JSON.stringify(current.settings)) return current.settings
      const condition: Record<string, string> = current
        ? { 'If-Match': '"' + current.updated_at + '"' }
        : { 'If-None-Match': '*' }
      const result = await putRow(key, next, version, condition)
      if (result) return result.settings
    }
    throw new Error('تنظیمات هم‌زمان تغییر کرد. دوباره تلاش کنید.')
  })
}
