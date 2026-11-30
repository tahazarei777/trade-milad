import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { databaseSetting, refreshSetting, updateSetting } from '../services/chart-settings.service'

export const WATCHLIST_KEY = 'workspace:watchlist'

export function normalizeSymbols(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((item): item is string => typeof item === 'string')
    .map(item => item.trim().toUpperCase()).filter(Boolean))]
}

export const useWatchlistStore = defineStore('watchlist', () => {
  const readSymbols = () => normalizeSymbols(databaseSetting<{ symbols: string[] }>(WATCHLIST_KEY)?.symbols)
  const symbols = ref(readSymbols())
  const count = computed(() => symbols.value.length)
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('trade:watchlist') : null

  async function refresh() {
    try {
      await refreshSetting(WATCHLIST_KEY)
      symbols.value = readSymbols()
    } catch { /* Keep the last confirmed list until the next refresh. */ }
  }
  if (channel) channel.onmessage = refresh
  window.addEventListener('focus', refresh)

  function hasSymbol(symbol: string) { return symbols.value.includes(symbol.trim().toUpperCase()) }

  async function edit(change: (previous: string[]) => string[]) {
    try {
      const result = await updateSetting(WATCHLIST_KEY, current => ({
        symbols: change(normalizeSymbols(current?.symbols)),
      }))
      symbols.value = normalizeSymbols(result.symbols)
      channel?.postMessage('updated')
      return true
    } catch {
      window.dispatchEvent(new CustomEvent('trade:plugin-notification', { detail: {
        title: 'واچ‌لیست', message: 'ذخیره در پایگاه داده ناموفق بود. دوباره تلاش کنید.', level: 'error',
      } }))
      return false
    }
  }

  async function addSymbol(symbol: string) {
    const value = symbol.trim().toUpperCase()
    if (!value || hasSymbol(value)) return false
    return edit(previous => [...new Set([...previous, value])])
  }

  function removeSymbol(symbol: string) {
    return edit(previous => previous.filter(item => item !== symbol.trim().toUpperCase()))
  }
  function clearWatchlist() { return edit(() => []) }

  return { symbols, count, hasSymbol, addSymbol, removeSymbol, clearWatchlist }
})
