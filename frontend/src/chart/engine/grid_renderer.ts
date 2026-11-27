import type { Candle } from '../../types'
import type { CoordinateSystem } from './coordinate_system'
import { COLORS } from './candle_renderer'

export interface PriceTick {
  price: number
  y: number
}

export interface TimeTick {
  time: number
  x: number
  label: string
}

export function computePriceTicks(coords: CoordinateSystem): PriceTick[] {
  const { chartH } = coords.layout
  const range = coords.priceMax - coords.priceMin
  if (range <= 0 || chartH <= 0) return []

  const targetCount = Math.max(2, Math.floor(chartH / 50))
  const rough = range / targetCount
  const exp = Math.floor(Math.log10(rough))
  const base = Math.pow(10, exp)
  const norm = rough / base

  let step: number
  if (norm < 1.5) step = base
  else if (norm < 3) step = 2 * base
  else if (norm < 7) step = 5 * base
  else step = 10 * base

  const ticks: PriceTick[] = []
  const start = Math.ceil(coords.priceMin / step) * step
  for (let p = start; p <= coords.priceMax; p += step) {
    ticks.push({ price: p, y: coords.priceToY(p) })
  }
  return ticks
}

export function renderGrid(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  priceTicks: PriceTick[],
  timeTicks: TimeTick[],
): void {
  const { chartX, chartY, chartW, chartH } = coords.layout

  ctx.save()
  ctx.strokeStyle = COLORS.grid
  ctx.lineWidth = 1

  for (const t of priceTicks) {
    ctx.beginPath()
    ctx.moveTo(chartX, t.y)
    ctx.lineTo(chartX + chartW, t.y)
    ctx.stroke()
  }

  for (const t of timeTicks) {
    ctx.beginPath()
    ctx.moveTo(t.x, chartY)
    ctx.lineTo(t.x, chartY + chartH)
    ctx.stroke()
  }

  ctx.restore()
}

export function renderPriceAxis(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  priceTicks: PriceTick[],
): void {
  const { priceAxisX, priceAxisW, chartY, chartH } = coords.layout

  ctx.save()
  ctx.fillStyle = COLORS.background
  ctx.fillRect(priceAxisX, chartY, priceAxisW, chartH)

  ctx.strokeStyle = COLORS.axisLine
  ctx.beginPath()
  ctx.moveTo(priceAxisX, chartY)
  ctx.lineTo(priceAxisX, chartY + chartH)
  ctx.stroke()

  ctx.fillStyle = COLORS.axisText
  ctx.font = '11px -apple-system, "Segoe UI", sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  for (const t of priceTicks) {
    ctx.fillText(t.price.toFixed(2), priceAxisX + 8, t.y)
  }

  ctx.restore()
}

export function renderTimeAxis(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  timeTicks: TimeTick[],
): void {
  const { chartX, chartW, timeAxisY, timeAxisH } = coords.layout

  ctx.save()
  ctx.fillStyle = COLORS.background
  ctx.fillRect(chartX, timeAxisY, chartW, timeAxisH)

  ctx.strokeStyle = COLORS.axisLine
  ctx.beginPath()
  ctx.moveTo(chartX, timeAxisY)
  ctx.lineTo(chartX + chartW, timeAxisY)
  ctx.stroke()

  ctx.fillStyle = COLORS.axisText
  ctx.font = '11px -apple-system, "Segoe UI", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  for (const t of timeTicks) {
    ctx.fillText(t.label, t.x, timeAxisY + timeAxisH / 2)
  }

  ctx.restore()
}

export function renderWatermark(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  symbol: string,
  timeframe: string,
): void {
  const { chartX, chartY, chartW, chartH } = coords.layout

  ctx.save()
  ctx.fillStyle = COLORS.watermark
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.font = 'bold 72px -apple-system, "Segoe UI", sans-serif'
  ctx.fillText(symbol, chartX + chartW / 2, chartY + chartH / 2 - 20)

  ctx.font = 'bold 40px -apple-system, "Segoe UI", sans-serif'
  ctx.fillText(timeframe, chartX + chartW / 2, chartY + chartH / 2 + 50)

  ctx.restore()
}

export function renderLastPriceLine(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  lastCandle: Candle | null,
): void {
  if (!lastCandle) return
  const { chartX, chartY, chartW, chartH, priceAxisX, priceAxisW } = coords.layout

  const y = coords.priceToY(lastCandle.close)
  if (y < chartY || y > chartY + chartH) return

  const isUp = lastCandle.close >= lastCandle.open
  const color = isUp ? COLORS.lastPriceUp : COLORS.lastPriceDown

  ctx.save()
  ctx.strokeStyle = color
  ctx.setLineDash([2, 2])
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(chartX, y)
  ctx.lineTo(chartX + chartW, y)
  ctx.stroke()
  ctx.setLineDash([])

  const labelText = lastCandle.close.toFixed(2)
  const labelH = 20
  ctx.fillStyle = color
  ctx.fillRect(priceAxisX, y - labelH / 2, priceAxisW, labelH)

  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 11px -apple-system, "Segoe UI", sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(labelText, priceAxisX + 6, y)

  ctx.restore()
}