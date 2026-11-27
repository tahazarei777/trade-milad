import type { Candle } from '../../types'
import type { CoordinateSystem } from './coordinate_system'
import { COLORS } from './candle_renderer'

export interface CrosshairState {
  visible: boolean
  x: number
  y: number
}

export function renderCrosshair(
  ctx: CanvasRenderingContext2D,
  coords: CoordinateSystem,
  candles: Candle[],
  state: CrosshairState,
): void {
  if (!state.visible || candles.length === 0) return

  const {
    chartX,
    chartY,
    chartW,
    chartH,
    priceAxisX,
    priceAxisW,
    timeAxisY,
    timeAxisH,
  } = coords.layout

  if (state.x < chartX || state.x > chartX + chartW) return
  if (state.y < chartY || state.y > chartY + chartH) return

  const barIndexFloat = coords.xToBar(state.x)
  const barIndex = Math.round(barIndexFloat)
  const clampedIndex = Math.max(0, Math.min(candles.length - 1, barIndex))
  const snappedX = coords.barToX(clampedIndex)
  const price = coords.yToPrice(state.y)

  ctx.save()

  ctx.strokeStyle = COLORS.crosshair
  ctx.setLineDash([4, 4])
  ctx.lineWidth = 1

  ctx.beginPath()
  ctx.moveTo(snappedX, chartY)
  ctx.lineTo(snappedX, chartY + chartH)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(chartX, state.y)
  ctx.lineTo(chartX + chartW, state.y)
  ctx.stroke()

  ctx.setLineDash([])

  // Price label
  const priceLabel = price.toFixed(2)
  ctx.font = 'bold 11px -apple-system, "Segoe UI", sans-serif'
  const labelH = 20
  ctx.fillStyle = '#363a45'
  ctx.fillRect(priceAxisX, state.y - labelH / 2, priceAxisW, labelH)

  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(priceLabel, priceAxisX + 6, state.y)

  // Time label
  const candle = candles[clampedIndex]
  const timeLabel = formatTimeLabel(candle.time)
  const timeLabelW = ctx.measureText(timeLabel).width + 16
  const timeX = Math.max(
    chartX,
    Math.min(chartX + chartW - timeLabelW, snappedX - timeLabelW / 2),
  )
  ctx.fillStyle = '#363a45'
  ctx.fillRect(timeX, timeAxisY, timeLabelW, timeAxisH)

  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(timeLabel, timeX + timeLabelW / 2, timeAxisY + timeAxisH / 2)

  ctx.restore()
}

function formatTimeLabel(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  const yyyy = d.getUTCFullYear()
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const HH = String(d.getUTCHours()).padStart(2, '0')
  const MM = String(d.getUTCMinutes()).padStart(2, '0')
  return `${yyyy}-${mo}-${dd} ${HH}:${MM}`
}