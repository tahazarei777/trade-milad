export interface Layout {
  chartX: number
  chartY: number
  chartW: number
  chartH: number
  priceAxisX: number
  priceAxisW: number
  timeAxisY: number
  timeAxisH: number
  totalW: number
  totalH: number
}

export class CoordinateSystem {
  constructor(
    public readonly layout: Layout,
    public readonly startIndex: number,
    public readonly barSpacing: number,
    public readonly priceMin: number,
    public readonly priceMax: number,
  ) {}

  get endIndex(): number {
    return this.startIndex + this.layout.chartW / this.barSpacing
  }

  barToX(index: number): number {
    return (
      this.layout.chartX +
      (index - this.startIndex + 0.5) * this.barSpacing
    )
  }

  xToBar(x: number): number {
    return this.startIndex + (x - this.layout.chartX) / this.barSpacing - 0.5
  }

  priceToY(price: number): number {
    const range = this.priceMax - this.priceMin
    if (range <= 0) return this.layout.chartY + this.layout.chartH / 2
    const ratio = (this.priceMax - price) / range
    return this.layout.chartY + this.layout.chartH * ratio
  }

  yToPrice(y: number): number {
    const ratio = (y - this.layout.chartY) / this.layout.chartH
    return this.priceMax - ratio * (this.priceMax - this.priceMin)
  }
}