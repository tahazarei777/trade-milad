
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'

const STORAGE_KEY = 'trade-milad:watchlist:v1'

function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase()
}

function normalizeSymbols(value: unknown): string[] {
  if (!Array.isArray(value)) return []

  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === 'string')
        .map(normalizeSymbol)
        .filter(Boolean),
    ),
  ]
}

function readStorage(): string[] {
  if (typeof window === 'undefined') return []

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? normalizeSymbols(JSON.parse(raw)) : []
  } catch (error) {
    console.error('[Watchlist] Read failed:', error)
    return []
  }
}

export const useWatchlistStore = defineStore('watchlist', () => {
  const symbols = ref<string[]>(readStorage())

  const count = computed(() => symbols.value.length)

  function hasSymbol(symbol: string): boolean {
    return symbols.value.includes(normalizeSymbol(symbol))
  }

  function persist(): void {
    if (typeof window === 'undefined') return

    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(symbols.value),
      )
    } catch (error) {
      console.error('[Watchlist] Save failed:', error)
    }
  }

  function addSymbol(symbol: string): boolean {
    const normalized = normalizeSymbol(symbol)

    if (!normalized || hasSymbol(normalized)) {
      return false
    }

    symbols.value = [...symbols.value, normalized]
    return true
  }

  function removeSymbol(symbol: string): void {
    const normalized = normalizeSymbol(symbol)

    symbols.value = symbols.value.filter(
      item => item !== normalized,
    )
  }

  function clearWatchlist(): void {
    symbols.value = []
  }

  // Automatically persist every change.
  watch(
    symbols,
    persist,
    { deep: true },
  )

  // Synchronize other tabs.
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
      if (
        event.key !== STORAGE_KEY &&
        event.key !== null
      ) {
        return
      }

      if (event.newValue === null) {
        symbols.value = []
        return
      }

      try {
        symbols.value = normalizeSymbols(
          JSON.parse(event.newValue),
        )
      } catch {
        symbols.value = []
      }
    })
  }

  return {
    symbols,
    count,
    hasSymbol,
    addSymbol,
    removeSymbol,
    clearWatchlist,
  }
})
