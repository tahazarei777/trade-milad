/**
 * Shared persistence layer for chart, indicator, drawing and workspace settings.
 *
 * The browser cache keeps the chart usable offline. Server writes are queued
 * and retried on the next sync; each domain owns a stable, versioned key.
 */

export interface ChartSettingsDocument<T = unknown> {
  schemaVersion: number
  settings: T
}

interface ServerRow {
  setting_key: string
  schema_version: number
  settings: unknown
}

const API = "/api/chart-settings"
const CACHE_PREFIX = "trade:settings:v2:"
const PENDING_KEY = "trade:settings:v2:pending"

function readObject(key: string): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) || "{}")
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, boolean>
      : {}
  } catch {
    return {}
  }
}

function readCache<T>(key: string): ChartSettingsDocument<T> | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key)
    if (!raw) return null
    const value = JSON.parse(raw) as ChartSettingsDocument<T>
    if (!value || typeof value !== "object" || !("settings" in value)) return null
    return value
  } catch {
    return null
  }
}

function writeCache<T>(key: string, document: ChartSettingsDocument<T>): void {
  localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(document))
}

export function getCachedChartSettings<T>(key: string): T | null {
  return readCache<T>(key)?.settings ?? null
}

export function saveChartSettingsLocally<T>(
  key: string,
  settings: T,
  schemaVersion = 1,
): void {
  writeCache(key, { schemaVersion, settings })
  const pending = readObject(PENDING_KEY)
  pending[key] = true
  localStorage.setItem(PENDING_KEY, JSON.stringify(pending))
}

async function putDocument(
  key: string,
  document: ChartSettingsDocument,
): Promise<void> {
  const response = await fetch(`${API}/${encodeURIComponent(key)}`, {
    method: "PUT",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      schema_version: document.schemaVersion,
      settings: document.settings,
    }),
  })
  if (!response.ok) {
    throw new Error(`Chart settings save failed (${response.status}).`)
  }
}

export async function saveChartSettings<T>(
  key: string,
  settings: T,
  schemaVersion = 1,
): Promise<void> {
  const document = { schemaVersion, settings }
  saveChartSettingsLocally(key, settings, schemaVersion)
  const pending = readObject(PENDING_KEY)
  try {
    await putDocument(key, document)
    delete pending[key]
  } finally {
    localStorage.setItem(PENDING_KEY, JSON.stringify(pending))
  }
}

/**
 * Pulls remote settings unless a local write is pending, then flushes pending
 * documents. The callback lets the owning component merge the remote document
 * with its current schema defaults without coupling this service to UI state.
 */
const syncListeners = new Set<(key: string, document: ChartSettingsDocument) => void>()
let syncInFlight: Promise<void> | null = null

async function performChartSettingsSync(): Promise<void> {
  const response = await fetch(API, { headers: { Accept: "application/json" } })
  if (!response.ok) throw new Error(`Chart settings load failed (${response.status}).`)
  const payload = await response.json() as { settings?: ServerRow[] }
  const rows = Array.isArray(payload.settings) ? payload.settings : []
  const pending = readObject(PENDING_KEY)
  const remoteKeys = new Set<string>()

  for (const row of rows) {
    if (!row || typeof row.setting_key !== "string" || !row.settings || typeof row.settings !== "object") continue
    const key = row.setting_key
    remoteKeys.add(key)
    if (pending[key]) continue
    const document = {
      schemaVersion: Number.isInteger(row.schema_version) ? row.schema_version : 1,
      settings: row.settings,
    }
    writeCache(key, document)
    for (const listener of syncListeners) listener(key, document)
  }

  for (const key of Object.keys(pending)) {
    if (!pending[key]) continue
    const document = readCache(key)
    if (!document) {
      delete pending[key]
      continue
    }
    await putDocument(key, document)
    delete pending[key]
  }

  localStorage.setItem(PENDING_KEY, JSON.stringify(pending))
}


export function syncChartSettings(
  onRemote?: (key: string, document: ChartSettingsDocument) => void,
): Promise<void> {
  if (onRemote) syncListeners.add(onRemote)
  if (!syncInFlight) {
    syncInFlight = performChartSettingsSync().finally(() => {
      syncInFlight = null
      syncListeners.clear()
    })
  }
  return syncInFlight
}
