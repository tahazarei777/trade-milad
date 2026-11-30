export type ChartCrosshairMode = "normal" | "magnet" | "hidden"
export type ChartPriceScaleMode = "normal" | "logarithmic" | "percentage" | "indexedTo100"

export interface ChartAppearanceSettings {
  backgroundColor: string
  textColor: string
  gridColor: string
  gridVisible: boolean
  upColor: string
  downColor: string
  crosshairColor: string
  crosshairMode: ChartCrosshairMode
  priceScaleMode: ChartPriceScaleMode
  rightOffset: number
  barSpacing: number
  timeVisible: boolean
  secondsVisible: boolean
}

export const DEFAULT_CHART_APPEARANCE: ChartAppearanceSettings = {
  backgroundColor: "#10141c",
  textColor: "#9ca8bc",
  gridColor: "#1e2531",
  gridVisible: true,
  upColor: "#2cb69c",
  downColor: "#f06476",
  crosshairColor: "#7888a5",
  crosshairMode: "normal",
  priceScaleMode: "normal",
  rightOffset: 5,
  barSpacing: 7,
  timeVisible: true,
  secondsVisible: false,
}
