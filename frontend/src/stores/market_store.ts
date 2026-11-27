import { defineStore } from 'pinia'
import { computed, ref, shallowRef, triggerRef } from 'vue'
import type { Candle, MarketPrice } from '../types'
import { fetchCandles, fetchOlderCandles, fetchSymbols } from '../services/market_service'
import { type MarketConnectionStatus, MarketWebSocketClient } from '../services/market_websocket'

const MAX_HISTORY_PAGE_SIZE = 2000

function extractError(error: unknown): string {
  const err = error as { response?: { data?: { detail?: string } }; message?: string }
  return err.response?.data?.detail ?? err.message ?? String(error)
}

function normalizeCandles(input: Candle[]): Candle[] {
  const unique = new Map<number, Candle>()
  for (const candle of input) {
    if (
      !Number.isFinite(candle.time) || candle.time <= 0 ||
      !Number.isFinite(candle.open) || !Number.isFinite(candle.high) ||
      !Number.isFinite(candle.low) || !Number.isFinite(candle.close) ||
      !Number.isFinite(candle.volume) || candle.volume < 0
    ) continue
    unique.set(candle.time, candle)
  }
  return Array.from(unique.values()).sort((a, b) => a.time - b.time)
}

function mergeCandles(historical: Candle[], current: Candle[]): Candle[] {
  const merged = new Map<number, Candle>()
  for (const candle of historical) merged.set(candle.time, candle)
  for (const candle of current) merged.set(candle.time, candle)
  return Array.from(merged.values()).sort((a, b) => a.time - b.time)
}

export const useMarketStore = defineStore('market', () => {
  const exchange = ref('lbank')
  const symbol = ref('BTC/USDT')
  const timeframe = ref('1m')
  const symbols = ref<string[]>([])
  const symbolsLoading = ref(false)
  const symbolsError = ref<string | null>(null)
  const limit = ref(1000)
  const candles = shallowRef<Candle[]>([])
  const livePrice = shallowRef<MarketPrice | null>(null)
  const loading = ref(false)
  const syncing = ref(false)
  const historyLoading = ref(false)
  const historyExhausted = ref(false)
  const historyError = ref<string | null>(null)
  const error = ref<string | null>(null)
  const source = ref<'db' | 'lbank' | null>(null)
  const connectionStatus = ref<MarketConnectionStatus>('disconnected')
  const connectionError = ref<string | null>(null)
  const live = computed(() => connectionStatus.value === 'connected')
  const oldestLoadedTime = computed(() => candles.value[0]?.time ?? null)
  const newestLoadedTime = computed(() => candles.value[candles.value.length - 1]?.time ?? null)
  const hasMoreHistory = computed(() => !historyExhausted.value)
  let websocketClient: MarketWebSocketClient | null = null
  let loadRequestId = 0

  function getParams() {
    return {
      exchange: exchange.value,
      symbol: symbol.value,
      timeframe: timeframe.value,
      limit: limit.value,
    }
  }

  function upsertCandle(candle: Candle): void {
    const current = candles.value
    const lastIndex = current.length - 1
    const last = current[lastIndex]

    if (!last) {
      candles.value = [candle]
      source.value = 'lbank'
      return
    }
    if (candle.time === last.time) {
      current[lastIndex] = candle
      triggerRef(candles)
      source.value = 'lbank'
      return
    }
    if (candle.time > last.time) {
      current.push(candle)
      triggerRef(candles)
      source.value = 'lbank'
      return
    }

    let low = 0
    let high = current.length - 1
    while (low <= high) {
      const middle = Math.floor((low + high) / 2)
      const middleTime = current[middle].time
      if (middleTime === candle.time) {
        const updated = [...current]
        updated[middle] = candle
        candles.value = updated
        source.value = 'lbank'
        return
      }
      if (middleTime < candle.time) low = middle + 1
      else high = middle - 1
    }
    const updated = [...current]
    updated.splice(low, 0, candle)
    candles.value = updated
    source.value = 'lbank'
  }

  function upsertLivePrice(price: MarketPrice): void {
    const expectedSymbol = symbol.value.trim().toUpperCase().replace('_', '/')
    const receivedSymbol = price.symbol.trim().toUpperCase().replace('_', '/')
    if (price.exchange.toLowerCase() !== exchange.value.toLowerCase()) return
    if (receivedSymbol !== expectedSymbol) return
    if (!Number.isFinite(price.price) || price.price <= 0) return
    if (!Number.isFinite(price.timestamp) || price.timestamp <= 0) return

    const current = livePrice.value
    if (current && price.timestamp < current.timestamp) return
    livePrice.value = price
  }

  async function loadSymbols(): Promise<void> {
    symbolsLoading.value = true
    symbolsError.value = null
    try {
      const result = await fetchSymbols(exchange.value)
      symbols.value = Array.from(
        new Set(result.symbols.map(value => value.toUpperCase())),
      ).sort()
    } catch (e) {
      symbolsError.value = extractError(e)
    } finally {
      symbolsLoading.value = false
    }
  }

  async function load(): Promise<void> {
    const wasLive = websocketClient !== null
    if (wasLive) stopLive()
    const requestId = ++loadRequestId
    loading.value = true
    error.value = null
    historyError.value = null
    historyLoading.value = false
    historyExhausted.value = false
    source.value = null
    candles.value = []
    livePrice.value = null

    try {
      const result = await fetchCandles(getParams())
      if (requestId !== loadRequestId) return
      candles.value = normalizeCandles(result.candles)
      source.value = 'lbank'
    } catch (e) {
      if (requestId !== loadRequestId) return
      error.value = extractError(e)
      candles.value = []
    } finally {
      if (requestId === loadRequestId) {
        loading.value = false
        if (wasLive) startLive()
      }
    }
  }

  async function loadOlder(): Promise<void> {
    if (loading.value || historyLoading.value || historyExhausted.value || candles.value.length === 0) return
    const before = candles.value[0].time
    if (!Number.isFinite(before) || before <= 0) {
      historyExhausted.value = true
      return
    }
    const requestId = loadRequestId
    const pageSize = Math.min(Math.max(1, limit.value), MAX_HISTORY_PAGE_SIZE)
    historyLoading.value = true
    historyError.value = null

    try {
      const result = await fetchOlderCandles({
        exchange: exchange.value,
        symbol: symbol.value,
        timeframe: timeframe.value,
        before,
        limit: pageSize,
      })
      if (requestId !== loadRequestId) return
      const older = normalizeCandles(result.candles).filter(candle => candle.time < before)
      if (older.length === 0) {
        historyExhausted.value = true
        return
      }
      const current = candles.value
      const existingTimes = new Set(current.map(candle => candle.time))
      const newCandles = older.filter(candle => !existingTimes.has(candle.time))
      if (newCandles.length === 0) {
        historyExhausted.value = true
        return
      }
      candles.value = mergeCandles(newCandles, current)
      source.value = 'lbank'
      if (older.length < pageSize) historyExhausted.value = true
      const newOldest = candles.value[0]?.time
      if (newOldest === undefined || newOldest >= before) historyExhausted.value = true
    } catch (e) {
      if (requestId !== loadRequestId) return
      historyError.value = extractError(e)
    } finally {
      if (requestId === loadRequestId) historyLoading.value = false
    }
  }

  async function refreshHistory(): Promise<void> {
    const requestId = loadRequestId
    try {
      const result = await fetchCandles(getParams())
      if (requestId !== loadRequestId) return
      candles.value = mergeCandles(result.candles, candles.value)
      source.value = 'lbank'
    } catch (e) {
      if (requestId !== loadRequestId) return
      connectionError.value = extractError(e)
    }
  }

  async function sync(): Promise<void> {
    syncing.value = true
    error.value = null
    try {
      const result = await fetchCandles(getParams())
      candles.value = mergeCandles(result.candles, candles.value)
      source.value = 'lbank'
    } catch (e) {
      error.value = extractError(e)
    } finally {
      syncing.value = false
    }
  }

  function startLive(_intervalMs?: number): void {
    if (websocketClient !== null) return
    connectionError.value = null
    connectionStatus.value = 'connecting'
    const client = new MarketWebSocketClient()
    websocketClient = client
    let hasConnected = false
    let reconnectPending = false

    client.connect(
      {
        exchange: exchange.value,
        symbol: symbol.value,
        timeframe: timeframe.value,
      },
      {
        onStatus(status) {
          if (websocketClient !== client) return
          connectionStatus.value = status
          if (status === 'reconnecting' && hasConnected) reconnectPending = true
          if (status === 'connected') {
            const wasReconnect = reconnectPending
            hasConnected = true
            reconnectPending = false
            if (wasReconnect) void refreshHistory()
          }
        },
        onCandle(candle) {
          if (websocketClient !== client) return
          upsertCandle(candle)
        },
        onPrice(price) {
          if (websocketClient !== client) return
          upsertLivePrice(price)
        },
        onError(message) {
          if (websocketClient !== client) return
          connectionError.value = message
        },
      },
    )
  }

  function stopLive(): void {
    const client = websocketClient
    websocketClient = null
    client?.stop()
    connectionStatus.value = 'disconnected'
    connectionError.value = null
    livePrice.value = null
  }

  return {
    exchange,
    symbol,
    timeframe,
    limit,
    candles,
    livePrice,
    loading,
    syncing,
    error,
    source,
    historyLoading,
    historyExhausted,
    historyError,
    hasMoreHistory,
    oldestLoadedTime,
    newestLoadedTime,
    live,
    connectionStatus,
    connectionError,
    symbols,
    symbolsLoading,
    symbolsError,
    loadSymbols,
    load,
    loadOlder,
    sync,
    refreshHistory,
    startLive,
    stopLive,
  }
})
