export interface PriceRange {
  min: number
  max: number
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export class Viewport {
  barSpacing = 8
  rightOffset = 10
  priceRange: PriceRange | null = null

  static readonly MIN_BAR_SPACING = 1.5
  static readonly MAX_BAR_SPACING = 80

  /**
   * Zoom X around a pixel anchor. Anchor stays under the same bar.
   */
  zoomX(
    anchorX: number,
    factor: number,
    chartW: number,
    totalCandles: number,
  ): void {
    const oldSpacing = this.barSpacing
    const newSpacing = clamp(
      oldSpacing * factor,
      Viewport.MIN_BAR_SPACING,
      Viewport.MAX_BAR_SPACING,
    )
    if (Math.abs(newSpacing - oldSpacing) < 0.001) return
    if (totalCandles === 0 || chartW <= 0) return

    const oldEndIndex = totalCandles - 1 + this.rightOffset
    const oldStartIndex = oldEndIndex - chartW / oldSpacing
    const anchorBarIndex = oldStartIndex + anchorX / oldSpacing

    const newStartIndex = anchorBarIndex - anchorX / newSpacing
    const newEndIndex = newStartIndex + chartW / newSpacing
    const newRightOffset = newEndIndex - (totalCandles - 1)

    this.barSpacing = newSpacing
    this.rightOffset = newRightOffset
  }

  /**
   * Zoom Y around a pixel anchor. Anchor stays at the same price.
   */
  zoomY(
    anchorY: number,
    factor: number,
    chartH: number,
    baseRange: PriceRange,
  ): void {
    const rangeSize = baseRange.max - baseRange.min
    if (rangeSize <= 0 || chartH <= 0) return

    const ratio = clamp(anchorY / chartH, 0, 1)
    const priceAtAnchor = baseRange.max - ratio * rangeSize

    const newRangeSize = rangeSize / factor
    const newMax = priceAtAnchor + ratio * newRangeSize
    const newMin = newMax - newRangeSize

    this.priceRange = { min: newMin, max: newMax }
  }

  panX(dx: number): void {
    if (this.barSpacing <= 0) return
    this.rightOffset -= dx / this.barSpacing
  }

  panY(dy: number, chartH: number, baseRange: PriceRange): void {
    const rangeSize = baseRange.max - baseRange.min
    if (rangeSize <= 0 || chartH <= 0) return
    const priceDelta = (dy / chartH) * rangeSize
    this.priceRange = {
      min: baseRange.min + priceDelta,
      max: baseRange.max + priceDelta,
    }
  }

  reset(): void {
    this.barSpacing = 8
    this.rightOffset = 10
    this.priceRange = null
  }

  scrollToLatest(): void {
    this.rightOffset = 10
    this.priceRange = null
  }
}