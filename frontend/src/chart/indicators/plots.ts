import { LineStyle } from 'lightweight-charts'
import type { ISeriesApi, UTCTimestamp } from 'lightweight-charts'

type PlotPoint = { time: UTCTimestamp; value?: number }

export class IndicatorPlot {
  private count = 0
  private tail: PlotPoint | undefined
  private invalidated = false

  constructor(readonly series: ISeriesApi<'Line'>) {}

  invalidate() {
    this.invalidated = true
  }

  sync(count: number, start: number, getPoint: (index: number) => PlotPoint) {
    if (this.invalidated || count < this.count || start < this.count - 1 || (start === 0 && count > 0)) {
      this.series.setData(Array.from({ length: count }, (_, index) => getPoint(index)))
      this.tail = count ? getPoint(count - 1) : undefined
    } else {
      for (let index = Math.min(start, this.count); index < count; index++) {
        const point = getPoint(index)
        if (this.tail?.time !== point.time || this.tail.value !== point.value) {
          this.series.update(point)
          this.tail = point
        }
      }
    }
    this.count = count
    this.invalidated = false
  }
}

export function lineStyle(style: string): LineStyle {
  if (style === 'dashed') return LineStyle.Dashed
  if (style === 'dotted') return LineStyle.Dotted
  return LineStyle.Solid
}

export function withOpacity(color: string, opacity: number): string {
  const hex = color.replace('#', '')
  const full = hex.length === 3 ? [...hex].map(char => char.repeat(2)).join('') : hex
  const value = Number.parseInt(full, 16)
  if (!Number.isFinite(value)) return color
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${opacity / 100})`
}
