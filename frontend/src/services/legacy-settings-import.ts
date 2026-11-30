import { databaseSetting, updateSetting } from './chart-settings.service'
import { canonicalDrawingToolId } from './drawing-settings.service'
import { normalizeSymbols, WATCHLIST_KEY } from '../stores/watchlist_store'

const prefix = 'trade:settings:v2:'
const keys = {
  watchlist: 'trade-milad:watchlist:v1',
  rsi: 'trade-milad-rsi-indicators-v2',
  sma: 'trade-milad-triple-sma-v1',
  compact: 'trade-milad-indicator-settings',
  drawing: 'trade:drawing-tool-settings:v1',
  position: 'trade:position-tool-settings:v1',
  pendingTools: 'trade:drawing-tool-settings-pending:v1',
  pending: prefix + 'pending',
}
type Document = Record<string, unknown>
function record(value: unknown): Document {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Document : {}
}

// Read only keys owned by previous releases. A browser with storage disabled can use the database directly.
function previousSettings() {
  const snapshot = new Map<string, string>()
  try {
    const storage = window.localStorage
    const owned = new Set(Object.values(keys))
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key || !(owned.has(key) || key.startsWith(prefix))) continue
      const raw = storage.getItem(key)
      if (raw !== null) snapshot.set(key, raw)
    }
    return { storage, snapshot }
  } catch { return null }
}

export async function migrateLegacySettings() {
  const previous = previousSettings()
  if (!previous?.snapshot.size) return
  const { snapshot, storage } = previous
  const read = (key: string): unknown => snapshot.has(key) ? JSON.parse(snapshot.get(key)!) : undefined
  const pending = record(read(keys.pending))
  const documents = new Map<string, { settings: Document, version: number, overwrite: boolean }>()
  function collect(key: string, settings: Document, overwrite = false, version = 1) {
    documents.set(key, { settings, version, overwrite })
  }

  const compact = record(read(keys.compact))
  const rsi = record(compact.rsi)
  if (rsi.enabled) {
    collect('indicators:rsi', { items: [{
      id: 'legacy-rsi', inputs: { length: Math.max(2, Math.min(5000, Number(rsi.period) || 14)) },
      style: { upperValue: Math.max(50, Math.min(100, Number(rsi.overbought) || 70)), lowerValue: Math.max(0, Math.min(50, Number(rsi.oversold) || 30)) },
    }] })
  }
  if (Array.isArray(compact.sma) && compact.sma.some(line => record(line).enabled)) {
    const lines = compact.sma.map(record)
    collect('indicators:triple-sma', { items: [{
      id: 'legacy-triple-sma',
      inputs: { lines: lines.map(line => Number(line.period) > 0 ? { length: Math.min(5000, Number(line.period)) } : {}) },
      style: { lines: lines.map(line => ({ visible: !!line.enabled, ...(line.color ? { color: line.color } : {}) })) },
    }] })
  }
  for (const [source, key] of [[keys.rsi, 'indicators:rsi'], [keys.sma, 'indicators:triple-sma']]) {
    const items = read(source)
    if (Array.isArray(items)) collect(key, { items })
  }
  for (const source of snapshot.keys()) {
    if (!source.startsWith(prefix) || source === keys.pending) continue
    const key = source.slice(prefix.length)
    const cached = record(read(source))
    const settings = Array.isArray(cached.settings) ? { items: cached.settings } : record(cached.settings)
    if (!documents.has(key) || pending[key] === true) collect(key, settings, pending[key] === true, Number(cached.schemaVersion) || 1)
  }

  const drawing = record(read(keys.drawing))
  const positions = record(read(keys.position))
  const pendingTools = record(read(keys.pendingTools))
  for (const id of new Set([...Object.keys(drawing), ...Object.keys(positions)])) {
    const key = 'drawing-tools:' + canonicalDrawingToolId(id)
    if (!documents.has(key) || pendingTools[id] === true) {
      collect(key, { ...record(drawing[id]), ...(positions[id] ? { position: positions[id] } : {}) }, pendingTools[id] === true)
    }
  }
  for (const [key, candidate] of documents) {
    if (!candidate.overwrite && databaseSetting(key)) continue
    await updateSetting(key, existing => candidate.overwrite ? candidate.settings : existing ?? candidate.settings, candidate.version)
  }
  if (snapshot.has(keys.watchlist)) {
    const legacySymbols = normalizeSymbols(read(keys.watchlist))
    await updateSetting(WATCHLIST_KEY, current => ({ symbols: normalizeSymbols([...normalizeSymbols(current?.symbols), ...legacySymbols]) }))
  }

  // Retry interrupted transfers on the next load. Leave unrelated and concurrently changed keys intact.
  for (const [key, raw] of snapshot) {
    if (storage.getItem(key) === raw) storage.removeItem(key)
  }
}
