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
import { renderCrosshair, type CrosshairState } from './crosshair_renderer'

const PRICE_AXIS_W = 68
const TIME_AXIS_H = 28

export class ChartEngine {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private viewport = new Viewport()
  private crosshair: CrosshairState = { visible: false, x: 0, y: 0 }
  private candles: Candle[] = []
  private symbol = 'BTC/USDT'
  private timeframe = '1m'
  private rafId: number | null = null

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D context not available')
    this.ctx = ctx
    this.resize()
  }

  setCandles(candles: Candle[]): void {
    this.candles = candles
    this.scheduleRender()
  }

  setSymbol(symbol: string, timeframe: string): void {
    this.symbol = symbol
    this.timeframe = timeframe
    this.scheduleRender()
  }

  getLayout(): Layout {
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    return {
      chartX: 0,
      chartY: 0,
      chartW: w - PRICE_AXIS_W,
      chartH: h - TIME_AXIS_H,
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
    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr
      this.canvas.height = h * dpr
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.scheduleRender()
  }

  resetView(): void {
    this.viewport.reset()
    this.scheduleRender()
  }

  scrollToLatest(): void {
    this.viewport.scrollToLatest()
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
    this.viewport.zoomY(anchorY, factor, layout.chartH, baseRange)
    this.scheduleRender()
  }

  pan(dx: number, dy: number): void {
    const layout = this.getLayout()
    this.viewport.panX(dx)
    if (dy !== 0) {
      const range = this.currentPriceRange(layout)
      this.viewport.panY(dy, layout.chartH, range)
    }
    this.scheduleRender()
  }

  setCrosshair(visible: boolean, x: number, y: number): void {
    this.crosshair = { visible, x, y }
    this.scheduleRender()
  }

  getCrosshairCandle(): Candle | null {
    if (!this.crosshair.visible || this.candles.length === 0) return null
    const coords = this.buildCoordinateSystem(this.getLayout())
    const barIndex = Math.round(coords.xToBar(this.crosshair.x))
    const idx = Math.max(0, Math.min(this.candles.length - 1, barIndex))
    return this.candles[idx] ?? null
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
  }

  // --------------------------------------------------------------------------

  private currentPriceRange(layout: Layout): PriceRange {
    if (this.viewport.priceRange) return this.viewport.priceRange
    return this.autoPriceRange(layout)
  }

  private autoPriceRange(layout: Layout): PriceRange {
    if (this.candles.length === 0) return { min: 0, max: 1 }
    const N = this.candles.length
    const endIndex = N - 1 + this.viewport.rightOffset
    const startIndex = endIndex - layout.chartW / this.viewport.barSpacing
    const start = Math.max(0, Math.floor(startIndex))
    const end = Math.min(N - 1, Math.ceil(endIndex))

    let min = Number.POSITIVE_INFINITY
    let max = Number.NEGATIVE_INFINITY
    for (let i = start; i <= end; i++) {
      const c = this.candles[i]
      if (c.low < min) min = c.low
      if (c.high > max) max = c.high
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { min: 0, max: 1 }
    }
    const pad = (max - min) * 0.1 || 1
    return { min: min - pad, max: max + pad }
  }

  private buildCoordinateSystem(layout: Layout): CoordinateSystem {
    const N = this.candles.length
    const endIndex = N - 1 + this.viewport.rightOffset
    const startIndex = endIndex - layout.chartW / this.viewport.barSpacing
    const range = this.currentPriceRange(layout)
    return new CoordinateSystem(
      layout,
      startIndex,
      this.viewport.barSpacing,
      range.min,
      range.max,
    )
  }

  private scheduleRender(): void {
    if (this.rafId !== null) return
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null
      this.render()
    })
  }

  private render(): void {
    const ctx = this.ctx
    const layout = this.getLayout()
    const { totalW, totalH, chartX, chartY, chartW, chartH } = layout

    ctx.fillStyle = COLORS.background
    ctx.fillRect(0, 0, totalW, totalH)

    if (this.candles.length === 0) {
      ctx.fillStyle = COLORS.axisText
      ctx.font = '14px -apple-system, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(
        'No data — click Sync',
        chartX + chartW / 2,
        chartY + chartH / 2,
      )
      return
    }

    const coords = this.buildCoordinateSystem(layout)

    // Time ticks
    const timeTicks: TimeTick[] = []
    const targetTicks = Math.max(3, Math.floor(chartW / 110))
    const visibleBars = coords.endIndex - coords.startIndex
    const step = Math.max(1, Math.round(visibleBars / targetTicks))
    const start = Math.max(0, Math.ceil(coords.startIndex))
    const end = Math.min(this.candles.length - 1, Math.floor(coords.endIndex))

    for (let i = start; i <= end; i += step) {
      timeTicks.push({
        time: this.candles[i].time,
        x: coords.barToX(i),
        label: formatAxisTime(this.candles[i].time),
      })
    }

    const priceTicks = computePriceTicks(coords)

    renderGrid(ctx, coords, priceTicks, timeTicks)
    renderVolume(ctx, coords, this.candles, coords.startIndex, coords.endIndex)
    renderCandles(ctx, coords, this.candles, coords.startIndex, coords.endIndex)
    renderWatermark(ctx, coords, this.symbol, this.timeframe)
    renderLastPriceLine(ctx, coords, this.candles[this.candles.length - 1])
    renderPriceAxis(ctx, coords, priceTicks)
    renderTimeAxis(ctx, coords, timeTicks)
    renderCrosshair(ctx, coords, this.candles, this.crosshair)
  }
}

function formatAxisTime(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  const HH = String(d.getUTCHours()).padStart(2, '0')
  const MM = String(d.getUTCMinutes()).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${dd}/${mo} ${HH}:${MM}`
}