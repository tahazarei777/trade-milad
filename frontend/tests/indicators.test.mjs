import assert from 'node:assert/strict'
import test from 'node:test'
import { createRsi, createSma } from '../src/chart/indicators/calculations.ts'
import { closeTime, firstChartClose, higherIndexAt, isHigherTimeframe } from '../src/chart/indicators/timeframes.ts'

const bar = (close, time, volume = 1, is_closed = true) => ({
  time, open: close, high: close, low: close, close, volume, is_closed,
})
const bars = prices => prices.map((close, index) => bar(close, (index + 1) * 60))
const rsiInputs = { length: 3, source: 'close', maType: 'none', maLength: 4, bbStdDev: 2, divergence: false }
const nearly = (actual, expected, tolerance = 1e-8) => {
  if (expected === null) return assert.equal(actual, null)
  assert.ok(actual !== null && Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`)
}

test('RSI uses the mean of the first length deltas, then Wilder smoothing', () => {
  const calculation = createRsi(rsiInputs)
  calculation.sync(bars([100, 102, 101, 104, 103]))
  const values = calculation.values.map(value => value?.rsi ?? null)
  assert.deepEqual(values.slice(0, 3), [null, null, null])
  nearly(values[3], 100 - 100 / 6)
  nearly(values[4], 100 - 100 / 3)

  for (const [prices, expected] of [
    [[1, 2, 3, 4], 100], [[4, 3, 2, 1], 0], [[2, 2, 2, 2], 100],
  ]) {
    calculation.sync(bars(prices))
    assert.equal(calculation.values[3].rsi, expected)
  }
})

test('SMA uses the selected source, and has no values before a whole window', () => {
  const input = bars([1, 3, 9, 15])
  input[0] = { ...input[0], open: 3, high: 7, low: 1 }
  const calculation = createSma(2, 'ohlc4')
  calculation.sync(input)
  assert.deepEqual(calculation.values, [null, 3, 6, 12])
})

test('RSI smoothing and population Bollinger deviation match direct window calculations', () => {
  const input = bars(Array.from({ length: 550 }, (_, i) => 100 + Math.sin(i * 1.17) * 7 + i / 10))
  input.forEach((candle, index) => { candle.volume = index > 250 && index < 270 ? 0 : (index % 17) / 7 })
  for (const maType of ['sma', 'ema', 'rma', 'wma', 'vwma', 'sma-bb']) {
    const length = rsiInputs.maLength
    const calculation = createRsi({ ...rsiInputs, maType })
    calculation.sync(input)
    const rsi = calculation.values.slice(rsiInputs.length).map(value => value.rsi)
    let expected = null
    for (const [index, value] of rsi.entries()) {
      const row = calculation.values[index + rsiInputs.length]
      if (maType === 'ema') {
        const alpha = 2 / (length + 1)
        expected = expected === null ? value : alpha * value + (1 - alpha) * expected
      } else if (index >= length - 1) {
        const window = rsi.slice(index - length + 1, index + 1)
        const mean = window.reduce((total, value) => total + value, 0) / length
        if (maType === 'rma') expected = expected === null ? mean : (expected * (length - 1) + value) / length
        else if (maType === 'wma') {
          expected = window.reduce((total, value, position) => total + value * (position + 1), 0) / (length * (length + 1) / 2)
        } else if (maType === 'vwma') {
          const start = index + rsiInputs.length - length + 1
          const volumes = input.slice(start, start + length).map(candle => candle.volume)
          const sum = volumes.reduce((total, volume) => total + volume, 0)
          expected = sum > 0 ? window.reduce((total, value, position) => total + value * volumes[position], 0) / sum : null
        } else expected = mean
        if (maType === 'sma-bb') {
          const sd = Math.sqrt(window.reduce((sum, value) => sum + (value - mean) ** 2, 0) / length)
          nearly(row.upper, mean + 2 * sd)
          nearly(row.lower, mean - 2 * sd)
        }
      }
      nearly(row.average, expected)
    }
  }
})

test('live replacements, appends, replay and historical corrections match batch calculations', () => {
  const input = bars(Array.from({ length: 200 }, (_, index) => 10 + Math.sin(index) + index / 10))
  const options = { ...rsiInputs, maType: 'sma-bb', divergence: true }
  const stream = createRsi(options)
  const reference = createRsi(options)
  stream.sync(input)
  for (let update = 0; update < 100; update++) {
    input[199] = bar(10 + update / 50, input[199].time, 1, false)
    assert.equal(stream.sync(input), 199)
  }
  input[199] = { ...input[199], is_closed: true }
  input.push(bar(11, 12060), bar(13, 12120))
  assert.equal(stream.sync(input), 199)
  reference.sync(input.slice())
  assert.deepEqual(stream.values, reference.values)

  assert.equal(stream.sync(input, 150), 0)
  assert.equal(stream.values.length, 150)
  assert.equal(stream.sync(input, 151), 149)
  reference.sync(input.slice(0, 151))
  assert.deepEqual(stream.values, reference.values)

  const corrected = input.slice()
  corrected[20] = bar(100, input[20].time)
  assert.equal(stream.sync(corrected), 0)
  reference.sync(corrected.slice())
  assert.deepEqual(stream.values, reference.values)
})

test('divergence uses the rightmost pivot and a five-bar confirmation delay', () => {
  const input = bars(Array.from({ length: 500 }, (_, i) => 100 + Math.sin(i * 0.37) * 9 + Math.cos(i * 0.58) * 5))
  const result = createRsi({ ...rsiInputs, divergence: true })
  result.sync(input)
  const emitted = []
  let previousLow
  let previousHigh
  for (let index = rsiInputs.length + 5; index < input.length - 5; index++) {
    const rsi = result.values[index].rsi
    const left = result.values.slice(index - 5, index).map(value => value.rsi)
    const right = result.values.slice(index + 1, index + 6).map(value => value.rsi)
    if (left.every(value => value >= rsi) && right.every(value => value > rsi)) {
      if (previousLow && index - previousLow.index >= 6 && index - previousLow.index <= 61 &&
          rsi > previousLow.rsi && input[index].low < input[previousLow.index].low) {
        emitted.push([index + 5, 'bull', previousLow.index, index])
      }
      previousLow = { index, rsi }
    }
    if (left.every(value => value <= rsi) && right.every(value => value < rsi)) {
      if (previousHigh && index - previousHigh.index >= 6 && index - previousHigh.index <= 61 &&
          rsi < previousHigh.rsi && input[index].high > input[previousHigh.index].high) {
        emitted.push([index + 5, 'bear', previousHigh.index, index])
      }
      previousHigh = { index, rsi }
    }
  }
  assert.ok(emitted.some(signal => signal[1] === 'bull') && emitted.some(signal => signal[1] === 'bear'))
  assert.deepEqual(result.values.flatMap((value, index) => {
    const signal = value?.divergence
    return signal ? [[index, signal.kind, signal.from.candle.time / 60 - 1, signal.to.candle.time / 60 - 1]] : []
  }), emitted)
})

test('higher timeframe uses close times and excludes future values in replay', () => {
  const candles = Array.from({ length: 11 }, (_, index) => bar(1, 300 + index * 60, 1, index < 10))
  const higher = [bar(1, 300), bar(2, 600), bar(3, 900, 1, false)]
  const feed = { candles, timeframe: '1m', replaying: false }
  const project = (index, gaps = true, wait = true, overrides = {}) => higherIndexAt({ ...feed, ...overrides }, index, higher, '5m', gaps, wait)
  assert.equal(project(3), -1)
  assert.equal(project(4), 0)
  assert.equal(project(5), -1)
  assert.equal(project(5, false), 0)
  assert.equal(project(9), 1)
  assert.equal(project(10, true, false), 2)
  assert.equal(project(10), -1)
  assert.equal(project(8, false, false, { count: 9, replaying: true }), 0)
  assert.equal(project(10, false, false, { replaying: true }), 1)
  assert.equal(firstChartClose(feed, 600), 4)
  assert.equal(isHigherTimeframe('W', '1M'), false)
  assert.equal(isHigherTimeframe('M', '1w'), true)
  const february = Date.parse('2024-01-31T16:00:00Z') / 1000
  const march = Date.parse('2024-02-29T16:00:00Z') / 1000
  assert.equal(closeTime(bar(1, february), '1M'), march)
})
