import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import type {Candle} from '../types'

import {fetchCandles, fetchOlderCandles, fetchSymbols,} from '../services/market_service'
import {type MarketConnectionStatus, MarketWebSocketClient,} from '../services/market_websocket'

const MAX_HISTORY_PAGE_SIZE = 2000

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
            candle.time <= 0 ||
            !Number.isFinite(candle.open) ||
            !Number.isFinite(candle.high) ||
            !Number.isFinite(candle.low) ||
            !Number.isFinite(candle.close) ||
            !Number.isFinite(candle.volume) ||
            candle.volume < 0
        ) {
            continue
        }

        unique.set(candle.time, candle)
    }

    return Array.from(unique.values()).sort(
        (a, b) => a.time - b.time,
    )
}


/**
 * Merge two sorted candle collections.
 *
 * Current candles have priority over historical duplicates.
 */
function mergeCandles(
    historical: Candle[],
    current: Candle[],
): Candle[] {
    const merged = new Map<number, Candle>()

    for (const candle of historical) {
        merged.set(candle.time, candle)
    }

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
        const symbols = ref<string[]>([])
        const symbolsLoading = ref(false)
        const symbolsError = ref<string | null>(null)
        const limit = ref(1000)
        const candles = ref<Candle[]>([])
        const loading = ref(false)
        const syncing = ref(false)
        const historyLoading = ref(false)
        const historyExhausted = ref(false)
        const historyError = ref<string | null>(null)
        const error = ref<string | null>(null)
        const source = ref<'db' | 'lbank' | null>(null)
        const connectionStatus =
            ref<MarketConnectionStatus>('disconnected')
        const connectionError = ref<string | null>(null)
        const live = computed(
            () => connectionStatus.value === 'connected',
        )
        const oldestLoadedTime = computed(
            () => candles.value[0]?.time ?? null,
        )
        const newestLoadedTime = computed(
            () =>
                candles.value[candles.value.length - 1]?.time ??
                null,
        )
        const hasMoreHistory = computed(
            () => !historyExhausted.value,
        )
        let websocketClient: MarketWebSocketClient | null = null
        // Invalidates requests from an old symbol/timeframe.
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

            // Most common case: update the current candle.
            if (candle.time === last.time) {
                candles.value = [
                    ...current.slice(0, lastIndex),
                    candle,
                ]

                source.value = 'lbank'
                return
            }

            // Normal live case: append a new candle.
            if (candle.time > last.time) {
                candles.value = [
                    ...current,
                    candle,
                ]

                source.value = 'lbank'
                return
            }

            // Out-of-order message: binary search and upsert.
            let low = 0
            let high = current.length - 1

            while (low <= high) {
                const middle = Math.floor(
                    (low + high) / 2,
                )

                const middleTime = current[middle].time

                if (middleTime === candle.time) {
                    const updated = [...current]
                    updated[middle] = candle
                    candles.value = updated
                    source.value = 'lbank'
                    return
                }

                if (middleTime < candle.time) {
                    low = middle + 1
                } else {
                    high = middle - 1
                }
            }

            const updated = [...current]

            updated.splice(low, 0, candle)

            candles.value = updated
            source.value = 'lbank'
        }

        async function loadSymbols(): Promise<void> {
            symbolsLoading.value = true
            symbolsError.value = null

            try {
                const result = await fetchSymbols(exchange.value)

                symbols.value = Array.from(
                    new Set(
                        result.symbols.map(
                            value => value.toUpperCase(),
                        ),
                    ),
                ).sort()

            } catch (e) {
                symbolsError.value = extractError(e)

            } finally {
                symbolsLoading.value = false
            }
        }

        async function load(): Promise<void> {
            const wasLive = websocketClient !== null

            if (wasLive) {
                stopLive()
            }

            const requestId = ++loadRequestId

            loading.value = true
            error.value = null
            historyError.value = null

            historyLoading.value = false
            historyExhausted.value = false

            source.value = null
            candles.value = []

            try {
                const result = await fetchCandles(
                    getParams(),
                )

                if (requestId !== loadRequestId) return

                candles.value = normalizeCandles(
                    result.candles,
                )

                source.value = 'lbank'
            } catch (e) {
                if (requestId !== loadRequestId) return

                error.value = extractError(e)
                candles.value = []
            } finally {
                if (requestId === loadRequestId) {
                    loading.value = false

                    // Reconnect after changing symbol/timeframe.
                    if (wasLive) {
                        startLive()
                    }
                }
            }
        }


        /**
         * Load an older historical page.
         *
         * Called by ChartEngine when the visible range
         * approaches the oldest loaded candle.
         */
        async function loadOlder(): Promise<void> {
            if (loading.value) return
            if (historyLoading.value) return
            if (historyExhausted.value) return
            if (candles.value.length === 0) return

            const before = candles.value[0].time

            if (!Number.isFinite(before) || before <= 0) {
                historyExhausted.value = true
                return
            }

            const requestId = loadRequestId
            const pageSize = Math.min(
                Math.max(1, limit.value),
                MAX_HISTORY_PAGE_SIZE,
            )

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

                // Ignore responses belonging to an old dataset.
                if (requestId !== loadRequestId) return

                // Strictly older candles only.
                const older = normalizeCandles(
                    result.candles,
                ).filter(
                    candle => candle.time < before,
                )

                if (older.length === 0) {
                    historyExhausted.value = true
                    return
                }

                // Read the current array after the request completes.
                // It may contain newer WebSocket updates received
                // while the historical request was in progress.
                const current = candles.value

                const existingTimes = new Set(
                    current.map(candle => candle.time),
                )

                const newCandles = older.filter(
                    candle => !existingTimes.has(candle.time),
                )

                if (newCandles.length === 0) {
                    historyExhausted.value = true
                    return
                }

                // Prepend historical candles without deleting
                // already loaded candles or live updates.
                candles.value = mergeCandles(
                    newCandles,
                    current,
                )

                source.value = 'lbank'

                // A short page indicates that the available
                // historical range may have been exhausted.
                if (older.length < pageSize) {
                    historyExhausted.value = true
                }

                const newOldest = candles.value[0]?.time

                if (
                    newOldest === undefined ||
                    newOldest >= before
                ) {
                    historyExhausted.value = true
                }

            } catch (e) {
                if (requestId !== loadRequestId) return

                historyError.value = extractError(e)

            } finally {
                if (requestId === loadRequestId) {
                    historyLoading.value = false
                }
            }
        }


        /**
         * Refresh the latest REST window after reconnect.
         * Keep all previously loaded historical candles.
         */
        async function refreshHistory(): Promise<void> {
            const requestId = loadRequestId

            try {
                const result = await fetchCandles(
                    getParams(),
                )

                if (requestId !== loadRequestId) return

                candles.value = mergeCandles(
                    result.candles,
                    candles.value,
                )

                source.value = 'lbank'

            } catch (e) {
                if (requestId !== loadRequestId) return

                connectionError.value = extractError(e)
            }
        }


        /**
         * Manual refresh.
         * This does not write candles to PostgreSQL.
         */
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
                )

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
    },
)
