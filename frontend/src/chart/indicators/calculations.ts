import type { Candle } from '../../types'

export const priceSources = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'volume'] as const
export type PriceSource = typeof priceSources[number]
export type AverageType = 'none' | 'sma' | 'sma-bb' | 'ema' | 'rma' | 'wma' | 'vwma'

export interface IndicatorFeed {
  marketKey: string
  timeframe: string
  candles: Candle[]
  count: number | undefined
  revision: number
  replaying: boolean
}

export type VisibilityKey = 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months' | 'ranges'
export function timeframeGroup(timeframe: string): VisibilityKey {
  if (timeframe === 'M' || timeframe.endsWith('M') || timeframe.endsWith('y')) return 'months'
  if (/w$/i.test(timeframe)) return 'weeks'
  if (/d$/i.test(timeframe)) return 'days'
  if (/h$/i.test(timeframe)) return 'hours'
  if (/s$/i.test(timeframe)) return 'seconds'
  return 'minutes'
}

export function priceSource(candle: Candle, source: PriceSource): number {
  switch (source) {
    case 'open': return candle.open
    case 'high': return candle.high
    case 'low': return candle.low
    case 'hl2': return (candle.high + candle.low) / 2
    case 'hlc3': return (candle.high + candle.low + candle.close) / 3
    case 'ohlc4': return (candle.open + candle.high + candle.low + candle.close) / 4
    case 'hlcc4': return (candle.high + candle.low + 2 * candle.close) / 4
    case 'volume': return candle.volume
    default: return candle.close
  }
}

export function validLength(length: number): boolean {
  return Number.isInteger(length) && length >= 1 && length <= 5000
}

type Step<T> = (candle: Candle, commit: boolean) => T

// Commit everything before the last candle. Repeated updates to that last candle
// preview the same committed state, as Pine does on an open realtime bar.
export class IndicatorCalculation<T> {
  readonly values: T[] = []
  private step: Step<T>
  private input: Candle[] | undefined
  private tail: Candle | undefined

  constructor(private readonly createStep: () => Step<T>) {
    this.step = createStep()
  }

  sync(candles: Candle[], count = candles.length): number {
    const previousCount = this.values.length
    const committed = Math.max(0, previousCount - 1)
    const reset = candles !== this.input || count < previousCount
    if (!reset && count === previousCount && candles[count - 1] === this.tail) return count

    const start = reset ? 0 : committed
    if (reset) this.step = this.createStep()
    this.values.length = count
    for (let index = start; index < count; index++) {
      this.values[index] = this.step(candles[index], index < count - 1)
    }
    this.input = candles
    this.tail = candles[count - 1]
    return start
  }
}

class Average {
  private count = 0
  private origin = 0
  private sum = 0
  private mean = 0
  private varianceSum = 0
  private weighted = 0
  private weight = 0
  private nonzeroWeights = 0
  private recursive = 0
  private readonly window: { value: number; volume: number }[] = []

  constructor(private readonly type: AverageType, private readonly length: number) {}

  next(value: number, volume: number, commit: boolean): { average: number | null; deviation: number | null } {
    const { type, length, count } = this
    if (type === 'ema' || (type === 'rma' && count >= length)) {
      const alpha = type === 'ema' ? 2 / (length + 1) : 1 / length
      const average = count === 0 ? value : alpha * value + (1 - alpha) * this.recursive
      if (commit) {
        this.recursive = average
        this.count++
      }
      return { average, deviation: null }
    }

    const slot = count % length
    const old = this.window[slot]
    const origin = count === 0 ? value : this.origin
    const offset = value - origin
    const sum = this.sum + (offset - (old?.value ?? 0))
    let weighted = this.weighted
    let weight = this.weight
    let nonzeroWeights = this.nonzeroWeights
    let mean = this.mean
    let varianceSum = this.varianceSum
    if (type === 'wma') {
      weighted += old ? length * offset - this.sum : (count + 1) * offset
    } else if (type === 'vwma') {
      weighted += offset * volume - (old ? old.value * old.volume : 0)
      weight += volume - (old?.volume ?? 0)
      nonzeroWeights += Number(volume > 0) - Number((old?.volume ?? 0) > 0)
      if (nonzeroWeights === 0) weight = weighted = 0
    } else if (type === 'sma-bb') {
      const size = Math.min(count + 1, length)
      const delta = offset - (old?.value ?? mean)
      mean += delta / size
      varianceSum = Math.max(0, varianceSum + delta * (old ? offset - mean + old.value - this.mean : offset - mean))
    }

    let average: number | null = null
    let deviation: number | null = null
    if (count + 1 >= length) {
      if (type === 'wma') average = origin + weighted / (length * (length + 1) / 2)
      else if (type === 'vwma') average = weight > 0 ? origin + weighted / weight : null
      else average = origin + sum / length
      if (type === 'sma-bb') deviation = Math.sqrt(varianceSum / length)
    }
    if (commit) {
      this.window[slot] = { value: offset, volume }
      this.origin = origin
      this.sum = sum
      this.mean = mean
      this.varianceSum = varianceSum
      this.weighted = weighted
      this.weight = weight
      this.nonzeroWeights = nonzeroWeights
      this.count++
      if (average !== null) this.recursive = average
    }
    return { average, deviation }
  }
}

export function createSma(length: number, source: PriceSource): IndicatorCalculation<number | null> {
  return new IndicatorCalculation(() => {
    const average = new Average('sma', length)
    return (candle, commit) => average.next(priceSource(candle, source), candle.volume, commit).average
  })
}

type Pivot = { index: number; candle: Candle; value: number }
export type Divergence = { kind: 'bull' | 'bear'; from: Pivot; to: Pivot }

class Pivots {
  private index = 0
  private readonly window: Pivot[] = []
  private previousLow: Pivot | undefined
  private previousHigh: Pivot | undefined

  next(candle: Candle, value: number, commit: boolean): Divergence | null {
    const index = this.index
    const latest = { index, candle, value }
    let signal: Divergence | null = null
    if (index >= 10) {
      const pivot = this.window[(index - 5) % 10]
      let low = value > pivot.value
      let high = value < pivot.value
      for (let age = 10; age > 0 && (low || high); age--) {
        if (age === 5) continue
        const other = this.window[(index - age) % 10].value
        // On a plateau the rightmost extremum wins.
        low &&= age > 5 ? other >= pivot.value : other > pivot.value
        high &&= age > 5 ? other <= pivot.value : other < pivot.value
      }
      if (low) {
        const previous = this.previousLow
        if (previous && inPivotRange(previous, pivot) && pivot.value > previous.value && pivot.candle.low < previous.candle.low) {
          signal = { kind: 'bull', from: previous, to: pivot }
        }
        if (commit) this.previousLow = pivot
      }
      if (high) {
        const previous = this.previousHigh
        if (previous && inPivotRange(previous, pivot) && pivot.value < previous.value && pivot.candle.high > previous.candle.high) {
          signal = { kind: 'bear', from: previous, to: pivot }
        }
        if (commit) this.previousHigh = pivot
      }
    }
    if (commit) {
      this.window[index % 10] = latest
      this.index++
    }
    return signal
  }
}

function inPivotRange(previous: Pivot, pivot: Pivot): boolean {
  // TradingView checks barssince(pivotFound[1]) on the confirmation bar.
  const barsSince = pivot.index - previous.index - 1
  return barsSince >= 5 && barsSince <= 60
}

export interface RsiInputs {
  length: number
  source: PriceSource
  maType: AverageType
  maLength: number
  bbStdDev: number
  divergence: boolean
}

export interface RsiValue {
  rsi: number
  average: number | null
  upper: number | null
  lower: number | null
  divergence: Divergence | null
}

export function createRsi(inputs: RsiInputs): IndicatorCalculation<RsiValue | null> {
  return new IndicatorCalculation(() => {
    const gains = new Average('rma', inputs.length)
    const losses = new Average('rma', inputs.length)
    const smooth = inputs.maType === 'none' ? undefined : new Average(inputs.maType, inputs.maLength)
    const pivots = inputs.divergence ? new Pivots() : undefined
    let previous: number | undefined

    return (candle, commit) => {
      const value = priceSource(candle, inputs.source)
      const change = previous === undefined ? null : value - previous
      if (commit) previous = value
      if (change === null) return null

      const gain = gains.next(Math.max(change, 0), 0, commit).average
      const loss = losses.next(Math.max(-change, 0), 0, commit).average
      if (gain === null || loss === null) return null

      const rsi = loss === 0 ? 100 : gain === 0 ? 0 : 100 - 100 / (1 + gain / loss)
      const smoothing = smooth?.next(rsi, candle.volume, commit)
      const average = smoothing?.average ?? null
      const deviation = smoothing?.deviation ?? null
      return {
        rsi,
        average,
        upper: average !== null && deviation !== null ? average + deviation * inputs.bbStdDev : null,
        lower: average !== null && deviation !== null ? average - deviation * inputs.bbStdDev : null,
        divergence: pivots?.next(candle, rsi, commit) ?? null,
      }
    }
  })
}
