import type { Candle } from '../../types'
import type { IndicatorFeed } from './calculations'

export const indicatorTimeframes = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M'] as const
const seconds: Record<string, number> = {
  '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800,
}

export function nativeTimeframe(timeframe: string): string {
  if (timeframe === 'D' || timeframe === '1D') return '1d'
  if (timeframe === 'W' || timeframe === '1W') return '1w'
  if (timeframe === 'M') return '1M'
  return timeframe
}

export function isHigherTimeframe(target: string, chart: string): boolean {
  const chartIndex = indicatorTimeframes.findIndex(frame => frame === nativeTimeframe(chart))
  const targetIndex = indicatorTimeframes.findIndex(frame => frame === nativeTimeframe(target))
  return chartIndex >= 0 && targetIndex > chartIndex
}

export function closeTime(candle: Candle, timeframe: string): number {
  if (timeframe === '1M') {
    // LBank's calendar boundaries use UTC+8 (Asia/Shanghai).
    const offset = 8 * 3600
    const date = new Date((candle.time + offset) * 1000)
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / 1000 - offset
  }
  return candle.time + (seconds[timeframe] ?? 0)
}

function firstMatching(count: number, matches: (index: number) => boolean): number {
  let left = 0
  let right = count
  while (left < right) {
    const mid = (left + right) >>> 1
    if (matches(mid)) right = mid
    else left = mid + 1
  }
  return left
}

export function firstChartClose(feed: IndicatorFeed, time: number): number {
  return firstMatching(feed.count ?? feed.candles.length, index => closeTime(feed.candles[index], feed.timeframe) >= time)
}

export function visibleClose(feed: IndicatorFeed, index: number): number {
  const candle = feed.candles[index]
  if (candle.is_closed || index + 1 < (feed.count ?? feed.candles.length)) return closeTime(candle, feed.timeframe)
  return candle.time
}

export function higherIndexAt(
  feed: IndicatorFeed, chartIndex: number, candles: Candle[], timeframe: string, gaps: boolean, waitForClose: boolean,
): number {
  const last = chartIndex === (feed.count ?? feed.candles.length) - 1
  const chartBar = feed.candles[chartIndex]
  const latest = candles[candles.length - 1]
  let horizon = visibleClose(feed, chartIndex)
  if (last && !feed.replaying && !chartBar.is_closed && latest) {
    if (!waitForClose && !latest.is_closed &&
        latest.time < closeTime(chartBar, feed.timeframe) && horizon < closeTime(latest, timeframe)) {
      return candles.length - 1
    }
    // A native candle can close inside the current chart bar (e.g. month on week).
    if (latest.is_closed || latest.time > horizon) {
      const confirmed = latest.is_closed ? latest : candles[candles.length - 2]
      const end = confirmed?.is_closed ? closeTime(confirmed, timeframe) : 0
      if (end <= closeTime(chartBar, feed.timeframe)) horizon = Math.max(horizon, end)
    }
  }
  let index = firstMatching(candles.length, i => closeTime(candles[i], timeframe) > horizon) - 1
  while (index >= 0 && !candles[index].is_closed) index--
  if (index < 0 || !gaps) return index
  const previous = chartIndex === 0 ? chartBar.time : closeTime(feed.candles[chartIndex - 1], feed.timeframe)
  return closeTime(candles[index], timeframe) > previous ? index : -1
}
