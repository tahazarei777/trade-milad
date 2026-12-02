import { shallowReactive } from 'vue'
import { fetchCandles, fetchOlderCandles, type FetchCandlesParams } from '../../services/market_service'
import { MarketWebSocketClient } from '../../services/market_websocket'
import type { Candle } from '../../types'
import { closeTime } from './timeframes'

const PAGE_SIZE = 1000

export interface HigherCandles {
  candles: Candle[]
  revision: number
  loading: boolean
  error: string
  cover: (oldestChartTime: number, warmup: number) => void
  retry: () => void
  stop: () => void
}

export function openHigherCandles(marketKey: string, timeframe: string): HigherCandles {
  const [exchange, symbol] = marketKey.split(':')
  const params: FetchCandlesParams = { exchange, symbol, timeframe, limit: PAGE_SIZE }
  const client = new MarketWebSocketClient()
  const controller = new AbortController()
  const { signal } = controller
  let ready = false
  let filling = false
  let exhausted = false
  let reconnecting = false
  let refreshing = false
  let oldestChartTime = Infinity
  let warmup = 0

  const feed = shallowReactive<HigherCandles>({
    candles: [], revision: 0, loading: true, error: '',
    cover(time, bars) {
      oldestChartTime = time
      warmup = bars
      void fillHistory()
    },
    retry() {
      if (feed.loading) return
      feed.error = ''
      if (!ready || reconnecting) void refresh()
      else void fillHistory()
    },
    stop() {
      controller.abort()
      client.stop()
    },
  })

  function merge(incoming: Candle[]) {
    if (!incoming.length) return
    const byTime = new Map(feed.candles.map(candle => [candle.time, candle]))
    for (const candle of incoming) {
      if (candle.is_closed || !byTime.has(candle.time)) byTime.set(candle.time, candle)
    }
    feed.candles = [...byTime.values()].sort((a, b) => a.time - b.time)
  }

  function receive(candle: Candle) {
    const { candles } = feed
    const last = candles[candles.length - 1]
    if (!last || candle.time > last.time) {
      candles.push(candle)
      if (ready && last && (!last.is_closed || candle.time > closeTime(last, timeframe))) void refresh()
    } else if (candle.time === last.time && (!last.is_closed || candle.is_closed)) {
      candles[candles.length - 1] = candle
    } else if (candle.time < last.time) {
      merge([candle])
      return
    } else return
    feed.revision++
  }

  async function refresh() {
    if (signal.aborted || refreshing) return
    refreshing = true
    feed.loading = true
    try {
      const last = feed.candles[feed.candles.length - 1]
      const missed = ready && last ? Math.ceil((Date.now() / 1000 - last.time) / (closeTime(last, timeframe) - last.time)) : 0
      const result = await fetchCandles({ ...params, limit: Math.min(10000, Math.max(PAGE_SIZE, missed + 2)) }, signal)
      if (signal.aborted) return
      merge(result.candles)
      ready = true
      reconnecting = false
      feed.error = ''
    } catch {
      if (!signal.aborted) feed.error = 'دریافت کندل‌های اندیکاتور ناموفق بود.'
    } finally {
      refreshing = false
      if (!signal.aborted) feed.loading = filling
    }
    void fillHistory()
  }

  function hasWarmup() {
    return Boolean(feed.candles[warmup - 1] && feed.candles[warmup - 1].time < oldestChartTime)
  }

  async function fillHistory() {
    if (!ready || filling || exhausted || feed.error || signal.aborted || !Number.isFinite(oldestChartTime) || hasWarmup()) return
    filling = true
    feed.loading = true
    try {
      while (!hasWarmup() && !exhausted && !signal.aborted) {
        const oldest = feed.candles[0]?.time
        if (oldest === undefined) {
          exhausted = true
          break
        }
        const result = await fetchOlderCandles({ ...params, before: oldest }, signal)
        if (signal.aborted) return
        const older = result.candles.filter(candle => candle.time < oldest)
        exhausted = older.length === 0
        merge(older)
      }
    } catch {
      if (!signal.aborted) feed.error = 'دریافت تاریخچهٔ اندیکاتور ناموفق بود.'
    } finally {
      filling = false
      if (!signal.aborted) feed.loading = refreshing
    }
  }

  client.connect({ exchange, symbol, timeframe }, {
    onStatus(status) {
      if (status === 'reconnecting') reconnecting = true
      if (status === 'connected' && reconnecting) void refresh()
    },
    onCandle: receive,
    onError() {
      if (!signal.aborted) feed.error = 'اتصال زندهٔ اندیکاتور برقرار نیست.'
    },
  })
  void refresh()
  return feed
}
