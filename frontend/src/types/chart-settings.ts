export type ChartStyle = 'candles' | 'hollow' | 'line' | 'area'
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
  backgroundColor: "#131722",
  textColor: "#b2b5be",
  gridColor: "#20242f",
  gridVisible: true,
  upColor: "#26a69a",
  downColor: "#ef5350",
  crosshairColor: "#9598a1",
  crosshairMode: "normal",
  priceScaleMode: "normal",
  rightOffset: 5,
  barSpacing: 7,
  timeVisible: true,
  secondsVisible: false,
}
