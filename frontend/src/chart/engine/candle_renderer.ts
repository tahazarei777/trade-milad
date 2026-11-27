import type { Candle } from '../../types'
import type { CoordinateSystem } from './coordinate_system'

/**
 * TradingView dark theme colors.
 */
export const COLORS = {
  background: '#131722',
  grid: '#1e222d',
  axisLine: '#2a2e39',
  axisText: '#787b86',
  bullish: '#089981',
  bearish: '#f23645',
  bullishVolume: 'rgba(8, 153, 129, 0.4)',
  bearishVolume: 'rgba(242, 54, 69, 0.4)',
  crosshair: '#758696',
  lastPriceUp: '#089981',
  lastPriceDown: '#f23645',
  watermark: 'rgba(255, 255, 255, 0.05)',
  text: '#d1d4dc',
  accent: '#2962ff',
}

export function renderVolume(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  candles: Candle[],
  startIdx: number,
  endIdx: number,
): void {
  const { chartX, chartY, chartW, chartH } = coords.layout
  const volHeight = chartH * 0.18
  const volY = chartY + chartH - volHeight

  const start = Math.max(0, Math.floor(startIdx))
  const end = Math.min(candles.length - 1, Math.ceil(endIdx))
  if (start > end) return

  let maxVol = 0
  for (let i = start; i <= end; i++) {
    if (candles[i].volume > maxVol) maxVol = candles[i].volume
  }
  if (maxVol <= 0) return

  const barW = Math.max(1, coords.barSpacing * 0.7)

  ctx.save()
  ctx.beginPath()
  ctx.rect(chartX, chartY, chartW, chartH)
  ctx.clip()

  for (let i = start; i <= end; i++) {
    const c = candles[i]
    const x = coords.barToX(i)
    if (x < chartX - barW || x > chartX + chartW + barW) continue

    const h = (c.volume / maxVol) * volHeight
    const y = volY + volHeight - h
    const isUp = c.close >= c.open
    ctx.fillStyle = isUp ? COLORS.bullishVolume : COLORS.bearishVolume
    ctx.fillRect(x - barW / 2, y, barW, h)
  }

  ctx.restore()
}

export function renderCandles(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  candles: Candle[],
  startIdx: number,
  endIdx: number,
): void {
  const { chartX, chartY, chartW, chartH } = coords.layout
  const start = Math.max(0, Math.floor(startIdx))
  const end = Math.min(candles.length - 1, Math.ceil(endIdx))
  if (start > end) return

  const barW = Math.max(1, coords.barSpacing * 0.7)
  const wickW = Math.max(1, Math.min(barW, 1.5))

  ctx.save()
  ctx.beginPath()
  ctx.rect(chartX, chartY, chartW, chartH)
  ctx.clip()

  for (let i = start; i <= end; i++) {
    const c = candles[i]
    const x = coords.barToX(i)
    if (x < chartX - barW || x > chartX + chartW + barW) continue

    const isUp = c.close >= c.open
    const color = isUp ? COLORS.bullish : COLORS.bearish

    const yHigh = coords.priceToY(c.high)
    const yLow = coords.priceToY(c.low)
    const yOpen = coords.priceToY(c.open)
    const yClose = coords.priceToY(c.close)

    ctx.strokeStyle = color
    ctx.fillStyle = color

    // Wick
    ctx.beginPath()
    ctx.moveTo(x, yHigh)
    ctx.lineTo(x, yLow)
    ctx.lineWidth = wickW
    ctx.stroke()

    // Body
    const bodyTop = Math.min(yOpen, yClose)
    const bodyH = Math.max(1, Math.abs(yOpen - yClose))
    ctx.fillRect(x - barW / 2, bodyTop, barW, bodyH)
  }

  ctx.restore()
}