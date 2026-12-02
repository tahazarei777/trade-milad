import type { IChartApi, IPrimitivePaneRenderer, ISeriesApi, IPanePrimitivePaneView, UTCTimestamp } from 'lightweight-charts'
import type { Candle } from '../../types'
import type { RsiValue } from './calculations'
import { withOpacity } from './plots'

type Point = { time: UTCTimestamp; value: number }
export type DivergenceSegment = { from: Point; to: Point; color: string }
type FillStyle = {
  upper: number; lower: number
  background: string; bands: string; overbought: string; oversold: string
}
type BandPoint = { x: number; top: number; bottom: number }

export class RsiDecoration implements IPrimitivePaneRenderer {
  candles: Candle[] = []
  values: (RsiValue | null)[] = []
  segments: DivergenceSegment[] = []
  style: FillStyle = { upper: 70, lower: 30, background: '', bands: '', overbought: '', oversold: '' }
  private requestUpdate?: () => void
  private readonly views: IPanePrimitivePaneView[] = [{ zOrder: () => 'bottom', renderer: () => this }]

  constructor(private readonly chart: IChartApi, private readonly rsi: ISeriesApi<'Line'>) {}

  attached({ requestUpdate }: { requestUpdate: () => void }) { this.requestUpdate = requestUpdate }
  detached() { this.requestUpdate = undefined }
  paneViews() { return this.views }
  invalidate() { this.requestUpdate?.() }

  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]): void {
    const scale = this.chart.timeScale()
    const range = scale.getVisibleLogicalRange()
    if (!range || this.values.length === 0) return
    const { style } = this
    const from = Math.max(0, Math.floor(range.from) - 1)
    const to = Math.min(this.values.length - 1, Math.ceil(range.to) + 1)
    if (from > to) return
    const yUpper = this.rsi.priceToCoordinate(style.upper)
    const yLower = this.rsi.priceToCoordinate(style.lower)
    if (yUpper === null || yLower === null) return

    target.useMediaCoordinateSpace(({ context, mediaSize }) => {
      const xAt = (time: number) => scale.timeToCoordinate(time as UTCTimestamp)
      if (style.background) {
        const left = xAt(this.candles[from].time)
        const right = xAt(this.candles[to].time)
        if (left !== null && right !== null) {
          context.fillStyle = style.background
          context.fillRect(left, yUpper, right - left, yLower - yUpper)
        }
      }
      if (style.bands || style.overbought || style.oversold) {
        const band: BandPoint[] = []
        const overbought: BandPoint[] = []
        const oversold: BandPoint[] = []
        for (let index = from; index <= to; index++) {
          const value = this.values[index]
          if (!value) continue
          const x = xAt(this.candles[index].time)
          const y = this.rsi.priceToCoordinate(value.rsi)
          if (x === null || y === null) continue
          if (style.bands && value.upper !== null && value.lower !== null) {
            const top = this.rsi.priceToCoordinate(value.upper)
            const bottom = this.rsi.priceToCoordinate(value.lower)
            if (top !== null && bottom !== null) band.push({ x, top, bottom })
          }
          if (style.overbought) overbought.push({ x, top: y, bottom: yUpper })
          if (style.oversold) oversold.push({ x, top: yLower, bottom: y })
        }
        fillBand(context, band, style.bands)
        fillGradient(context, overbought, style.overbought, 0, yUpper, mediaSize.width, 0, yUpper)
        fillGradient(context, oversold, style.oversold, mediaSize.height, yLower, mediaSize.width, yLower, mediaSize.height)
      }
      for (const segment of this.segments) {
        if (segment.to.time < this.candles[from]?.time || segment.from.time > this.candles[to]?.time) continue
        const fromX = xAt(segment.from.time)
        const toX = xAt(segment.to.time)
        const fromY = this.rsi.priceToCoordinate(segment.from.value)
        const toY = this.rsi.priceToCoordinate(segment.to.value)
        if (fromX === null || fromY === null || toX === null || toY === null) continue
        context.strokeStyle = segment.color
        context.lineWidth = 2
        context.beginPath()
        context.moveTo(fromX, fromY)
        context.lineTo(toX, toY)
        context.stroke()
      }
    })
  }
}

function fillBand(context: CanvasRenderingContext2D, points: BandPoint[], color: string | CanvasGradient) {
  if (points.length < 2) return
  context.beginPath()
  context.moveTo(points[0].x, points[0].top)
  for (const point of points) context.lineTo(point.x, point.top)
  for (let index = points.length - 1; index >= 0; index--) context.lineTo(points[index].x, points[index].bottom)
  context.closePath()
  context.fillStyle = color
  context.fill()
}

function fillGradient(
  context: CanvasRenderingContext2D, points: BandPoint[], color: string, opaqueY: number, transparentY: number,
  width: number, top: number, bottom: number,
) {
  if (points.length < 2 || bottom <= top) return
  const gradient = context.createLinearGradient(0, opaqueY, 0, transparentY)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, withOpacity('#000000', 0))
  context.save()
  context.beginPath()
  context.rect(0, top, width, bottom - top)
  context.clip()
  fillBand(context, points, gradient)
  context.restore()
}
