
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import type { Candle } from '../types'

import {
  fetchCandles,
} from '../services/market_service'

import {
  MarketWebSocketClient,
  type MarketConnectionStatus,
} from '../services/market_websocket'


function extractError(error: unknown): string {
  const err = error as {
    response?: {
      data?: {
        detail?: string
      }
    }
    message?: string
  }

  return (
    err.response?.data?.detail ??
    err.message ??
    String(error)
  )
}


function normalizeCandles(
  input: Candle[],
): Candle[] {
  const unique = new Map<number, Candle>()

  for (const candle of input) {
    if (
      !Number.isFinite(candle.time) ||
      !Number.isFinite(candle.open) ||
      !Number.isFinite(candle.high) ||
      !Number.isFinite(candle.low) ||
      !Number.isFinite(candle.close) ||
      !Number.isFinite(candle.volume)
    ) {
      continue
    }

    unique.set(candle.time, candle)
  }

  return Array.from(unique.values()).sort(
    (a, b) => a.time - b.time,
  )
}


function mergeCandles(
  historical: Candle[],
  current: Candle[],
): Candle[] {
  const merged = new Map<number, Candle>()

  for (const candle of historical) {
    merged.set(candle.time, candle)
  }

  // Current in-memory candles take precedence.
  for (const candle of current) {
    merged.set(candle.time, candle)
  }

  return Array.from(merged.values()).sort(
    (a, b) => a.time - b.time,
  )
}


export const useMarketStore = defineStore(
  'market',
  () => {
    const exchange = ref('lbank')
    const symbol = ref('BTC/USDT')
    const timeframe = ref('1m')
    const limit = ref(1000)

    const candles = ref<Candle[]>([])

    const loading = ref(false)
    const syncing = ref(false)

    const error = ref<string | null>(null)

    const source = ref<'db' | 'lbank' | null>(
      null,
    )

    const connectionStatus =
      ref<MarketConnectionStatus>('disconnected')

    const connectionError = ref<string | null>(null)

    const live = computed(
      () => connectionStatus.value === 'connected',
    )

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
      const byTime = new Map<number, Candle>()

      for (const item of candles.value) {
        byTime.set(item.time, item)
      }

      // Same timestamp = update existing candle.
      // New timestamp = insert new candle.
      byTime.set(candle.time, candle)

      candles.value = Array.from(
        byTime.values(),
      )
        .sort((a, b) => a.time - b.time)
        .slice(-limit.value)

      source.value = 'lbank'
    }

    async function load(): Promise<void> {
      const wasLive = websocketClient !== null

      // Stop the previous symbol/timeframe stream
      // before loading a new history.
      if (wasLive) {
        stopLive()
      }

      const requestId = ++loadRequestId

      loading.value = true
      error.value = null
      source.value = null

      candles.value = []

      try {
        const result = await fetchCandles(
          getParams(),
        )

        if (requestId !== loadRequestId) return

        candles.value = normalizeCandles(
          result.candles,
        ).slice(-limit.value)

        source.value = 'lbank'
      } catch (e) {
        if (requestId !== loadRequestId) return

        error.value = extractError(e)
        candles.value = []
      } finally {
        if (requestId === loadRequestId) {
          loading.value = false

          // Reconnect after changing timeframe.
          if (wasLive) {
            startLive()
          }
        }
      }
    }

    async function refreshHistory(): Promise<void> {
      try {
        const result = await fetchCandles(
          getParams(),
        )

        // Keep the live WebSocket updates as the
        // authoritative values for matching timestamps.
        candles.value = mergeCandles(
          result.candles,
          candles.value,
        ).slice(-limit.value)

        source.value = 'lbank'
      } catch (e) {
        connectionError.value = extractError(e)
      }
    }

    async function sync(): Promise<void> {
      syncing.value = true
      error.value = null

      try {
        const result = await fetchCandles(
          getParams(),
        )

        candles.value = mergeCandles(
          result.candles,
          candles.value,
        ).slice(-limit.value)

        source.value = 'lbank'
      } catch (e) {
        error.value = extractError(e)
      } finally {
        syncing.value = false
      }
    }

    function startLive(
      _intervalMs?: number,
    ): void {
      // Do not create duplicate connections.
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

            if (
              status === 'reconnecting' &&
              hasConnected
            ) {
              reconnectPending = true
            }

            if (status === 'connected') {
              const wasReconnect = reconnectPending

              hasConnected = true
              reconnectPending = false

              if (wasReconnect) {
                // Fill possible gaps after reconnect.
                void refreshHistory()
              }
            }
          },

          onCandle(candle) {
            if (websocketClient !== client) return

            upsertCandle(candle)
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

      // Clear the reference before closing the socket.
      websocketClient = null

      client?.stop()

      connectionStatus.value = 'disconnected'
      connectionError.value = null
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
      connectionStatus,
      connectionError,

      load,
      sync,
      startLive,
      stopLive,
    }
  },
)
