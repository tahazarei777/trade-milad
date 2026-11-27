
import type { Candle } from '../../types'
import { Viewport, type PriceRange } from './viewport'
import { CoordinateSystem, type Layout } from './coordinate_system'
import { COLORS, renderCandles, renderVolume } from './candle_renderer'
import {
  computePriceTicks,
  renderGrid,
  renderLastPriceLine,
  renderPriceAxis,
  renderTimeAxis,
  renderWatermark,
  type TimeTick,
} from './grid_renderer'
import {
  renderCrosshair,
  type CrosshairState,
} from './crosshair_renderer'

const PRICE_AXIS_W = 68
const TIME_AXIS_H = 28
const CANDLE_ANIMATION_MS = 180
const HISTORY_PREFETCH_BARS = 40
const FOLLOW_LATEST_OFFSET = 12

interface CandleAnimation {
  from: Candle
  to: Candle
  startedAt: number
  duration: number
}

export interface ChartViewportState {
  startIndex: number
  endIndex: number
  firstVisibleTime: number | null
  oldestLoadedTime: number | null
  nearHistoryStart: boolean
  isAtLatest: boolean
}

type ViewportChangeHandler = (
  state: ChartViewportState,
) => void

function lerp(
  from: number,
  to: number,
  progress: number,
): number {
  return from + (to - from) * progress
}

function easeOutCubic(value: number): number {
  return 1 - Math.pow(1 - value, 3)
}

function sameCandleValues(
  a: Candle,
  b: Candle,
): boolean {
  return (
    a.time === b.time &&
    a.open === b.open &&
    a.high === b.high &&
    a.low === b.low &&
    a.close === b.close &&
    a.volume === b.volume &&
    a.is_closed === b.is_closed
  )
}

export class ChartEngine {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D

  private viewport = new Viewport()

  private crosshair: CrosshairState = {
    visible: false,
    x: 0,
    y: 0,
  }

  // Candles currently displayed by the renderer.
  private candles: Candle[] = []

  // Latest actual data received from the application.
  private targetCandles: Candle[] = []

  private candleAnimation: CandleAnimation | null = null

  private symbol = 'BTC/USDT'
  private timeframe = '1m'

  private rafId: number | null = null

  private viewportChangeHandler:
    ViewportChangeHandler | null = null

  private lastViewportSignature = ''

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas

    const ctx = canvas.getContext('2d')

    if (!ctx) {
      throw new Error('2D context not available')
    }

    this.ctx = ctx
    this.resize()
  }

  /**
   * Register a callback for visible-range changes.
   */
  setViewportChangeHandler(
    handler: ViewportChangeHandler | null,
  ): void {
    this.viewportChangeHandler = handler
    this.lastViewportSignature = ''
    this.scheduleRender()
  }

  /**
   * Receive new market candles.
   *
   * Incoming candles must be sorted by ascending timestamp.
   */
  setCandles(incoming: Candle[]): void {
    // The Market Store guarantees sorted and deduplicated candles.
    // Avoid sorting the entire history on every live tick.
    const next = [...incoming]

    const now = performance.now()

    this.advanceCandleAnimation(now)

    const previousTarget =
      this.targetCandles[
        this.targetCandles.length - 1
      ]

    const nextTarget = next[next.length - 1]

    if (!nextTarget) {
      this.targetCandles = []
      this.candles = []
      this.candleAnimation = null
      this.lastViewportSignature = ''
      this.scheduleRender()
      return
    }

    // Initial load: do not animate thousands of candles.
    if (!previousTarget || this.candles.length === 0) {
      this.targetCandles = next
      this.candles = next
      this.candleAnimation = null
      this.lastViewportSignature = ''

      this.scheduleRender()
      return
    }

    /*
     * Preserve the visible historical position when new candles
     * are appended while the user is inspecting older data.
     *
     * When following the latest candle, keep the normal right offset.
     */
    if (nextTarget.time > previousTarget.time) {
      const appendedCount = next.reduce(
        (count, candle) =>
          count + (candle.time > previousTarget.time ? 1 : 0),
        0,
      )

      if (
        appendedCount > 0 &&
        !this.isFollowingLatest()
      ) {
        this.viewport.rightOffset -= appendedCount
      }
    }

    const previousDisplayed = this.candles.find(
      candle => candle.time === previousTarget.time,
    ) ?? previousTarget

    this.targetCandles = next
    this.candles = [...next]

    const lastIndex = this.candles.length - 1

    // Same timestamp: update the existing candle smoothly.
    // This also handles older history being prepended.
    if (nextTarget.time === previousTarget.time) {
      this.candles[lastIndex] = previousDisplayed

      this.startLastCandleAnimation(
        previousDisplayed,
        nextTarget,
        now,
      )

      this.scheduleRender()
      return
    }

    // New timestamp: animate the new candle from its open.
    const previousCandleStillExists = next.some(
      candle => candle.time === previousTarget.time,
    )

    if (
      nextTarget.time > previousTarget.time &&
      previousCandleStillExists
    ) {
      const initialCandle: Candle = {
        ...nextTarget,
        high: nextTarget.open,
        low: nextTarget.open,
        close: nextTarget.open,
        volume: 0,
        is_closed: false,
      }

      this.candles[lastIndex] = initialCandle

      this.startLastCandleAnimation(
        initialCandle,
        nextTarget,
        now,
      )

      this.scheduleRender()
      return
    }

    // Symbol change, timeframe change or history replacement.
    this.candleAnimation = null
    this.lastViewportSignature = ''
    this.scheduleRender()
  }

  private startLastCandleAnimation(
    from: Candle,
    to: Candle,
    now: number,
  ): void {
    if (sameCandleValues(from, to)) {
      this.candles[this.candles.length - 1] = to
      this.candleAnimation = null
      return
    }

    this.candleAnimation = {
      from: { ...from },
      to: { ...to },
      startedAt: now,
      duration: CANDLE_ANIMATION_MS,
    }
  }

  /**
   * Advance OHLCV interpolation using the animation timestamp.
   */
  private advanceCandleAnimation(now: number): boolean {
    const animation = this.candleAnimation

    if (!animation) return false

    const lastIndex = this.candles.length - 1

    if (
      lastIndex < 0 ||
      this.candles[lastIndex].time !== animation.to.time
    ) {
      this.candleAnimation = null
      return false
    }

    const elapsed = Math.max(
      0,
      now - animation.startedAt,
    )

    const rawProgress = Math.min(
      1,
      elapsed / animation.duration,
    )

    const progress = easeOutCubic(rawProgress)

    const from = animation.from
    const to = animation.to

    const open = lerp(
      from.open,
      to.open,
      progress,
    )

    const close = lerp(
      from.close,
      to.close,
      progress,
    )

    const high = Math.max(
      lerp(from.high, to.high, progress),
      open,
      close,
    )

    const low = Math.min(
      lerp(from.low, to.low, progress),
      open,
      close,
    )

    const volume = Math.max(
      0,
      lerp(from.volume, to.volume, progress),
    )

    this.candles[lastIndex] = {
      time: to.time,
      open,
      high,
      low,
      close,
      volume,
      is_closed:
        rawProgress >= 1
          ? to.is_closed
          : false,
    }

    if (rawProgress >= 1) {
      this.candles[lastIndex] = to
      this.candleAnimation = null
      return false
    }

    return true
  }

  private isFollowingLatest(): boolean {
    return (
      this.viewport.rightOffset <= FOLLOW_LATEST_OFFSET
    )
  }

  setSymbol(
    symbol: string,
    timeframe: string,
  ): void {
    const changed =
      this.symbol !== symbol ||
      this.timeframe !== timeframe

    this.symbol = symbol
    this.timeframe = timeframe

    if (changed) {
      this.candles = []
      this.targetCandles = []
      this.candleAnimation = null
      this.viewport.reset()
      this.lastViewportSignature = ''
    }

    this.scheduleRender()
  }

  getLayout(): Layout {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight

    return {
      chartX: 0,
      chartY: 0,
      chartW: Math.max(0, w - PRICE_AXIS_W),
      chartH: Math.max(0, h - TIME_AXIS_H),
      priceAxisX: w - PRICE_AXIS_W,
      priceAxisW: PRICE_AXIS_W,
      timeAxisY: h - TIME_AXIS_H,
      timeAxisH: TIME_AXIS_H,
      totalW: w,
      totalH: h,
    }
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight

    if (w === 0 || h === 0) return

    if (
      this.canvas.width !== w * dpr ||
      this.canvas.height !== h * dpr
    ) {
      this.canvas.width = w * dpr
      this.canvas.height = h * dpr
    }

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.scheduleRender()
  }

  resetView(): void {
    this.viewport.reset()
    this.lastViewportSignature = ''
    this.scheduleRender()
  }

  scrollToLatest(): void {
    this.viewport.scrollToLatest()
    this.lastViewportSignature = ''
    this.scheduleRender()
  }

  zoomX(anchorX: number, factor: number): void {
    const layout = this.getLayout()

    this.viewport.zoomX(
      anchorX,
      factor,
      layout.chartW,
      this.candles.length,
    )

    this.scheduleRender()
  }

  zoomY(anchorY: number, factor: number): void {
    const layout = this.getLayout()
    const baseRange = this.currentPriceRange(layout)

    this.viewport.zoomY(
      anchorY,
      factor,
      layout.chartH,
      baseRange,
    )

    this.scheduleRender()
  }

  pan(dx: number, dy: number): void {
    const layout = this.getLayout()

    this.viewport.panX(dx)

    if (dy !== 0) {
      const range = this.currentPriceRange(layout)

      this.viewport.panY(
        dy,
        layout.chartH,
        range,
      )
    }

    this.scheduleRender()
  }

  setCrosshair(
    visible: boolean,
    x: number,
    y: number,
  ): void {
    this.crosshair = { visible, x, y }
    this.scheduleRender()
  }

  getCrosshairCandle(): Candle | null {
    if (
      !this.crosshair.visible ||
      this.candles.length === 0
    ) {
      return null
    }

    const coords = this.buildCoordinateSystem(
      this.getLayout(),
    )

    const barIndex = Math.round(
      coords.xToBar(this.crosshair.x),
    )

    const index = Math.max(
      0,
      Math.min(this.candles.length - 1, barIndex),
    )

    return this.candles[index] ?? null
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }

    this.candleAnimation = null
    this.viewportChangeHandler = null
  }

  // --------------------------------------------------------------------------
  // Viewport notifications
  // --------------------------------------------------------------------------

  private notifyViewportChange(
    coords: CoordinateSystem,
  ): void {
    if (!this.viewportChangeHandler) return
    if (this.candles.length === 0) return

    const startIndex = coords.startIndex
    const endIndex = coords.endIndex

    const firstIndex = Math.max(
      0,
      Math.min(
        this.candles.length - 1,
        Math.floor(startIndex),
      ),
    )

    const firstVisibleTime =
      this.candles[firstIndex]?.time ?? null

    const oldestLoadedTime =
      this.candles[0]?.time ?? null

    const nearHistoryStart =
      startIndex <= HISTORY_PREFETCH_BARS

    const isAtLatest = this.isFollowingLatest()

    const state: ChartViewportState = {
      startIndex,
      endIndex,
      firstVisibleTime,
      oldestLoadedTime,
      nearHistoryStart,
      isAtLatest,
    }

    // Avoid notifying repeatedly during candle animation
    // when the visible range has not actually changed.
    const signature = [
      startIndex.toFixed(1),
      endIndex.toFixed(1),
      firstVisibleTime ?? '',
      oldestLoadedTime ?? '',
      nearHistoryStart ? '1' : '0',
      isAtLatest ? '1' : '0',
      this.candles.length,
    ].join(':')

    if (signature === this.lastViewportSignature) {
      return
    }

    this.lastViewportSignature = signature

    this.viewportChangeHandler(state)
  }

  // --------------------------------------------------------------------------
  // Price calculations
  // --------------------------------------------------------------------------

  private currentPriceRange(
    layout: Layout,
  ): PriceRange {
    if (this.viewport.priceRange) {
      return this.viewport.priceRange
    }

    return this.autoPriceRange(layout)
  }

  private autoPriceRange(
    layout: Layout,
  ): PriceRange {
    if (this.candles.length === 0) {
      return { min: 0, max: 1 }
    }

    const count = this.candles.length

    const endIndex =
      count - 1 + this.viewport.rightOffset

    const startIndex =
      endIndex -
      layout.chartW / this.viewport.barSpacing

    const start = Math.max(
      0,
      Math.floor(startIndex),
    )

    const end = Math.min(
      count - 1,
      Math.ceil(endIndex),
    )

    let min = Number.POSITIVE_INFINITY
    let max = Number.NEGATIVE_INFINITY

    for (let i = start; i <= end; i++) {
      const candle = this.candles[i]

      if (candle.low < min) min = candle.low
      if (candle.high > max) max = candle.high
    }

    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max)
    ) {
      return { min: 0, max: 1 }
    }

    const padding = (max - min) * 0.1 || 1

    return {
      min: min - padding,
      max: max + padding,
    }
  }

  private buildCoordinateSystem(
    layout: Layout,
  ): CoordinateSystem {
    const count = this.candles.length

    const endIndex =
      count - 1 + this.viewport.rightOffset

    const startIndex =
      endIndex -
      layout.chartW / this.viewport.barSpacing

    const range = this.currentPriceRange(layout)

    return new CoordinateSystem(
      layout,
      startIndex,
      this.viewport.barSpacing,
      range.min,
      range.max,
    )
  }

  // --------------------------------------------------------------------------
  // Animation loop
  // --------------------------------------------------------------------------

  private scheduleRender(): void {
    if (this.rafId !== null) return

    this.rafId = requestAnimationFrame((timestamp) => {
      this.rafId = null

      const isAnimating =
        this.advanceCandleAnimation(timestamp)

      this.render()

      if (isAnimating) {
        this.scheduleRender()
      }
    })
  }

  // --------------------------------------------------------------------------
  // Canvas rendering
  // --------------------------------------------------------------------------

  private render(): void {
    const ctx = this.ctx
    const layout = this.getLayout()

    const {
      totalW,
      totalH,
      chartX,
      chartY,
      chartW,
      chartH,
    } = layout

    ctx.clearRect(0, 0, totalW, totalH)

    ctx.fillStyle = COLORS.background
    ctx.fillRect(0, 0, totalW, totalH)

    if (this.candles.length === 0) {
      ctx.fillStyle = COLORS.axisText
      ctx.font = '14px -apple-system, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'

      ctx.fillText(
        'Waiting for market data...',
        chartX + chartW / 2,
        chartY + chartH / 2,
      )

      return
    }

    const coords = this.buildCoordinateSystem(layout)

    const timeTicks: TimeTick[] = []

    const targetTicks = Math.max(
      3,
      Math.floor(chartW / 110),
    )

    const visibleBars =
      coords.endIndex - coords.startIndex

    const step = Math.max(
      1,
      Math.round(visibleBars / targetTicks),
    )

    const start = Math.max(
      0,
      Math.ceil(coords.startIndex),
    )

    const end = Math.min(
      this.candles.length - 1,
      Math.floor(coords.endIndex),
    )

    for (let i = start; i <= end; i += step) {
      timeTicks.push({
        time: this.candles[i].time,
        x: coords.barToX(i),
        label: formatAxisTime(this.candles[i].time),
      })
    }

    const priceTicks = computePriceTicks(coords)

    renderGrid(
      ctx,
      coords,
      priceTicks,
      timeTicks,
    )

    renderVolume(
      ctx,
      coords,
      this.candles,
      coords.startIndex,
      coords.endIndex,
    )

    renderCandles(
      ctx,
      coords,
      this.candles,
      coords.startIndex,
      coords.endIndex,
    )

    renderWatermark(
      ctx,
      coords,
      this.symbol,
      this.timeframe,
    )

    renderLastPriceLine(
      ctx,
      coords,
      this.candles[this.candles.length - 1],
    )

    renderPriceAxis(
      ctx,
      coords,
      priceTicks,
    )

    renderTimeAxis(
      ctx,
      coords,
      timeTicks,
    )

    renderCrosshair(
      ctx,
      coords,
      this.candles,
      this.crosshair,
    )

    // Notify the application after every actual viewport change.
    this.notifyViewportChange(coords)
  }
}

function formatAxisTime(unixSec: number): string {
  const date = new Date(unixSec * 1000)

  const HH = String(date.getUTCHours()).padStart(2, '0')
  const MM = String(date.getUTCMinutes()).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  const mo = String(date.getUTCMonth() + 1).padStart(2, '0')

  return `${dd}/${mo} ${HH}:${MM}`
}
