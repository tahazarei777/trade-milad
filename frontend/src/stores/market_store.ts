import { defineStore } from 'pinia'
import { ref } from 'vue'

import type { Candle } from '../types'
import {
  fetchCandles,
  fetchLiveCandles,
  syncCandles,
} from '../services/market_service'

function extractError(e: unknown): string {
  const err = e as {
    response?: { data?: { detail?: string } }
    message?: string
  }
  return err.response?.data?.detail ?? err.message ?? String(e)
}

export const useMarketStore = defineStore('market', () => {
  const exchange = ref('lbank')
  const symbol = ref('BTC/USDT')
  const timeframe = ref('1m')
  const limit = ref(1000)

  const candles = ref<Candle[]>([])
  const loading = ref(false)
  const syncing = ref(false)
  const error = ref<string | null>(null)
  const source = ref<'db' | 'lbank' | null>(null)
  const live = ref(false)

  let pollId: number | null = null

  async function load(): Promise<void> {
    loading.value = true
    error.value = null
    source.value = null

    const params = {
      exchange: exchange.value,
      symbol: symbol.value,
      timeframe: timeframe.value,
      limit: limit.value,
    }

    try {
      const dbResult = await fetchCandles(params)
      if (dbResult.candles.length > 0) {
        candles.value = dbResult.candles
        source.value = 'db'
        loading.value = false
        return
      }
    } catch {
      // DB unreachable or empty
    }

    try {
      const liveResult = await fetchLiveCandles(params)
      candles.value = liveResult.candles
      source.value = 'lbank'
    } catch (e) {
      error.value = extractError(e)
      candles.value = []
    } finally {
      loading.value = false
    }
  }

  async function silentRefresh(): Promise<void> {
    try {
      const result = await fetchLiveCandles({
        exchange: exchange.value,
        symbol: symbol.value,
        timeframe: timeframe.value,
        limit: limit.value,
      })
      candles.value = result.candles
      if (source.value === 'db') source.value = 'lbank'
    } catch {
      // swallow transient polling errors
    }
  }

  function onVisibility(): void {
    if (document.visibilityState === 'visible' && pollId !== null) {
      void silentRefresh()
    }
  }

  function startLive(intervalMs = 3000): void {
    if (pollId !== null) return
    live.value = true
    pollId = window.setInterval(silentRefresh, intervalMs)
    document.addEventListener('visibilitychange', onVisibility)
  }

  function stopLive(): void {
    if (pollId !== null) {
      clearInterval(pollId)
      pollId = null
    }
    live.value = false
    document.removeEventListener('visibilitychange', onVisibility)
  }

  async function sync(): Promise<void> {
    syncing.value = true
    error.value = null
    try {
      await syncCandles({
        exchange: exchange.value,
        symbol: symbol.value,
        timeframe: timeframe.value,
        max_candles: limit.value,
      })
      await load()
    } catch (e) {
      error.value = extractError(e)
    } finally {
      syncing.value = false
    }
  }

  return {
    exchange,
    symbol,
    timeframe,
    limit,
    candles,
    loading,
    syncing,
    error,
    source,
    live,
    load,
    sync,
    startLive,
    stopLive,
  }
})