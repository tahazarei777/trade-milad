import type { Candle } from '../../types'

const COLORS = {
  bg: '#0a192f',
  grid: '#233554',
  bullish: '#26a69a',
  bearish: '#ef5350',
  text: '#8892b0',
  accent: '#64ffda',
}

export interface RenderOptions {
  crosshairX?: number | null
}

export interface RenderResult {
  hoveredCandle: Candle | null
}

export function renderCandles(
  canvas: HTMLCanvasElement,
  candles: Candle[],
  options: RenderOptions = {},
): RenderResult {
  const ctx = canvas.getContext('2d')
  if (!ctx) return { hoveredCandle: null }

  const dpr = window.devicePixelRatio || 1
  const width = canvas.clientWidth
  const height = canvas.clientHeight

  if (width === 0 || height === 0) return { hoveredCandle: null }

  if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
    canvas.width = width * dpr
    canvas.height = height * dpr
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  ctx.fillStyle = COLORS.bg
  ctx.fillRect(0, 0, width, height)

  if (candles.length === 0) return { hoveredCandle: null }

  const padding = { top: 10, right: 70, bottom: 20, left: 10 }
  const chartW = Math.max(1, width - padding.left - padding.right)
  const chartH = Math.max(1, height - padding.top - padding.bottom)

  let minPrice = Number.POSITIVE_INFINITY
  let maxPrice = Number.NEGATIVE_INFINITY
  for (const c of candles) {
    if (c.low < minPrice) minPrice = c.low
    if (c.high > maxPrice) maxPrice = c.high
  }

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
    return { hoveredCandle: null }
  }

  const pricePad = (maxPrice - minPrice) * 0.05 || 1
  minPrice -= pricePad
  maxPrice += pricePad

  const priceToY = (p: number): number =>
    padding.top + chartH - ((p - minPrice) / (maxPrice - minPrice)) * chartH

  const candleSlot = chartW / candles.length
  const candleW = Math.max(1, candleSlot * 0.7)

  ctx.strokeStyle = COLORS.grid
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i <= 4; i++) {
    const y = padding.top + (chartH * i) / 4
    ctx.moveTo(padding.left, y)
    ctx.lineTo(padding.left + chartW, y)
  }
  ctx.stroke()

  ctx.fillStyle = COLORS.text
  ctx.font = '11px -apple-system, sans-serif'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  for (let i = 0; i <= 4; i++) {
    const price = maxPrice - ((maxPrice - minPrice) * i) / 4
    const y = padding.top + (chartH * i) / 4
    ctx.fillText(price.toFixed(2), padding.left + chartW + 6, y)
  }

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    const x = padding.left + i * candleSlot + candleSlot / 2
    const color = c.close >= c.open ? COLORS.bullish : COLORS.bearish

    ctx.strokeStyle = color
    ctx.fillStyle = color

    ctx.beginPath()
    ctx.moveTo(x, priceToY(c.high))
    ctx.lineTo(x, priceToY(c.low))
    ctx.stroke()

    const yOpen = priceToY(c.open)
    const yClose = priceToY(c.close)
    const bodyTop = Math.min(yOpen, yClose)
    const bodyH = Math.max(1, Math.abs(yOpen - yClose))
    ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH)
  }

  let hoveredCandle: Candle | null = null
  const crosshairX = options.crosshairX
  if (
    crosshairX != null &&
    crosshairX >= 0 &&
    crosshairX <= width
  ) {
    const localX = crosshairX - padding.left
    if (localX >= 0 && localX <= chartW) {
      const idx = Math.min(
        candles.length - 1,
        Math.max(0, Math.floor(localX / candleSlot)),
      )
      hoveredCandle = candles[idx]

      const x = padding.left + idx * candleSlot + candleSlot / 2
      ctx.strokeStyle = COLORS.accent
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(x, padding.top)
      ctx.lineTo(x, padding.top + chartH)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  return { hoveredCandle }
}