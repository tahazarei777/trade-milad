
import type { Candle } from '../../types'
import type { CoordinateSystem } from './coordinate_system'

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
  const {
    chartX,
    chartY,
    chartW,
    chartH,
  } = coords.layout

  const volumeHeight = chartH * 0.18
  const volumeY = chartY + chartH - volumeHeight

  const start = Math.max(0, Math.floor(startIdx))
  const end = Math.min(
    candles.length - 1,
    Math.ceil(endIdx),
  )

  if (start > end) return

  let maxVolume = 0

  for (let i = start; i <= end; i++) {
    if (candles[i].volume > maxVolume) {
      maxVolume = candles[i].volume
    }
  }

  if (maxVolume <= 0) return

  const barWidth = Math.max(
    1,
    coords.barSpacing * 0.7,
  )

  ctx.save()

  ctx.beginPath()
  ctx.rect(chartX, chartY, chartW, chartH)
  ctx.clip()

  for (let i = start; i <= end; i++) {
    const candle = candles[i]
    const x = coords.barToX(i)

    if (
      x < chartX - barWidth ||
      x > chartX + chartW + barWidth
    ) {
      continue
    }

    const height =
      (candle.volume / maxVolume) * volumeHeight

    const y = volumeY + volumeHeight - height

    const isBullish = candle.close >= candle.open

    ctx.fillStyle = isBullish
      ? COLORS.bullishVolume
      : COLORS.bearishVolume

    ctx.fillRect(
      x - barWidth / 2,
      y,
      barWidth,
      height,
    )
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
  const {
    chartX,
    chartY,
    chartW,
    chartH,
  } = coords.layout

  const start = Math.max(0, Math.floor(startIdx))

  const end = Math.min(
    candles.length - 1,
    Math.ceil(endIdx),
  )

  if (start > end) return

  const barWidth = Math.max(
    1,
    coords.barSpacing * 0.7,
  )

  const wickWidth = Math.max(
    1,
    Math.min(barWidth, 1.5),
  )

  ctx.save()

  ctx.beginPath()
  ctx.rect(chartX, chartY, chartW, chartH)
  ctx.clip()

  for (let i = start; i <= end; i++) {
    const candle = candles[i]

    const x = coords.barToX(i)

    if (
      x < chartX - barWidth ||
      x > chartX + chartW + barWidth
    ) {
      continue
    }

    const isBullish = candle.close >= candle.open

    const color = isBullish
      ? COLORS.bullish
      : COLORS.bearish

    const isLive =
      i === candles.length - 1 &&
      !candle.is_closed

    const yHigh = coords.priceToY(candle.high)
    const yLow = coords.priceToY(candle.low)
    const yOpen = coords.priceToY(candle.open)
    const yClose = coords.priceToY(candle.close)

    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineCap = 'round'

    // Subtle glow for the active candle.
    if (isLive) {
      ctx.shadowColor = color
      ctx.shadowBlur = 7
    }

    // Candle wick.
    ctx.beginPath()
    ctx.moveTo(x, yHigh)
    ctx.lineTo(x, yLow)
    ctx.lineWidth = wickWidth
    ctx.stroke()

    // Candle body.
    const bodyTop = Math.min(yOpen, yClose)

    const bodyHeight = Math.max(
      1,
      Math.abs(yOpen - yClose),
    )

    ctx.fillRect(
      x - barWidth / 2,
      bodyTop,
      barWidth,
      bodyHeight,
    )

    // Remove shadow before drawing next candle.
    ctx.shadowBlur = 0
    ctx.shadowColor = 'transparent'
  }

  ctx.restore()
}
