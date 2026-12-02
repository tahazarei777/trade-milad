import { factoryStyleFor, type Drawing, type DrawingKind, type DrawingStyle } from 'lightweight-charts-drawing'
import { databaseSetting, saveChartSettings } from './chart-settings.service'

export type PositionToolId = "long_position" | "short_position";

export interface PositionToolSettings {
  stopPercent: number;
  targetPercent: number;
  accountSize: number;
  riskPercent: number;
  leverage: number;
  lotSize: number;
  stopColor: string;
  targetColor: string;
  stopTransparency: number;
  targetTransparency: number;
  showStats: boolean;
  compactStats: boolean;
}

export interface PositionSettingsForm extends PositionToolSettings {
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
}

export interface DrawingSettingsForm {
  style: DrawingStyle;
  text: string;
  name: string;
  points: Array<{ time: number | null; price: number }>;
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  stopPercent: number;
  targetPercent: number;
  accountSize: number;
  riskPercent: number;
  leverage: number;
  lotSize: number;
}

export function isPositionKind(kind: string): kind is "long-position" | "short-position" {
  return kind === "long-position" || kind === "short-position";
}

export function drawingTimeInSeconds(value: unknown): number | null {
  if (typeof value === "number") {
    const time = value > 10_000_000_000 ? value / 1000 : value;
    return Number.isFinite(time) && Math.abs(time) <= 8.64e12 ? time : null;
  }
  if (typeof value === "string" && value.trim()) {
    const number = Number(value);
    if (Number.isFinite(number)) return drawingTimeInSeconds(number);
    const utc = /^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(value) ? value + "Z" : value;
    const time = Date.parse(utc) / 1000;
    return Number.isFinite(time) ? time : null;
  }
  if (value && typeof value === "object" && "year" in value && "month" in value && "day" in value) {
    const { year, month, day } = value;
    if (typeof year === "number" && typeof month === "number" && typeof day === "number") {
      const time = Date.UTC(year, month - 1, day) / 1000;
      return Number.isFinite(time) ? time : null;
    }
  }
  return null;
}

export function positionPrices(drawing: Pick<Drawing, "kind" | "points" | "style">, minMove: number) {
  const entryPrice = drawing.points[0].price;
  const legacyOffset = Math.abs((drawing.points[1]?.price ?? entryPrice) - entryPrice);
  const fallback = legacyOffset || minMove * 100;
  const sign = drawing.kind === "long-position" ? 1 : -1;
  return {
    entryPrice,
    stopPrice: entryPrice - sign * (drawing.style.stopLevel ?? fallback),
    targetPrice: entryPrice + sign * (drawing.style.profitLevel ?? fallback),
  };
}

export function positionPriceErrors(
  kind: "long-position" | "short-position",
  { entryPrice, stopPrice, targetPrice }: Pick<DrawingSettingsForm, "entryPrice" | "stopPrice" | "targetPrice">,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const isLong = kind === "long-position";
  const positive = (value: number) => Number.isFinite(value) && value > 0;

  if (!positive(entryPrice)) errors.entryPrice = "قیمت ورود باید بیشتر از صفر باشد.";
  if (!positive(stopPrice)) {
    errors.stopPrice = "قیمت حد ضرر باید بیشتر از صفر باشد.";
  } else if (positive(entryPrice) && !(isLong ? stopPrice < entryPrice : stopPrice > entryPrice)) {
    errors.stopPrice = isLong ? "حد ضرر باید پایین‌تر از قیمت ورود باشد." : "حد ضرر باید بالاتر از قیمت ورود باشد.";
  }
  if (!positive(targetPrice)) {
    errors.targetPrice = "قیمت حد سود باید بیشتر از صفر باشد.";
  } else if (positive(entryPrice) && !(isLong ? targetPrice > entryPrice : targetPrice < entryPrice)) {
    errors.targetPrice = isLong ? "حد سود باید بالاتر از قیمت ورود باشد." : "حد سود باید پایین‌تر از قیمت ورود باشد.";
  }
  return errors;
}

export const DEFAULT_POSITION_TOOL_SETTINGS: PositionToolSettings = {
  stopPercent: 0.5,
  targetPercent: 1,
  accountSize: 1000,
  riskPercent: 25,
  leverage: 10000,
  lotSize: 1,
  stopColor: "#f23645",
  targetColor: "#089981",
  stopTransparency: 80,
  targetTransparency: 80,
  showStats: false,
  compactStats: false,
};

const TOOL_ALIASES: Record<string, string> = {
  line: "trend_line",
  segment: "trend_line",
  trend_line: "trend_line",
  measure: "price_range",
  date_price_range: "date_and_price_range",
  long_position: "long_position",
  short_position: "short_position",
};

export function drawingKindFromToolId(toolId: string): DrawingKind {
  const aliases: Record<string, DrawingKind> = {
    line: "trend-line",
    segment: "trend-line",
    measure: "price-range",
    date_price_range: "date-and-price-range",
  };

  const id = String(toolId ?? "").trim();
  const kind = aliases[id] ?? id.replace(/_/g, "-");

  return kind as DrawingKind;
}

export function canonicalDrawingToolId(value: string): string {
  const normalized = String(value ?? "").trim().replace(/-/g, "_");
  return TOOL_ALIASES[normalized] ?? normalized;
}

interface ToolDefaults {
  style?: Partial<DrawingStyle>
  text?: string
  name?: string
  position?: Partial<PositionToolSettings>
}

function toolDefaults(toolId: string): ToolDefaults {
  return databaseSetting<ToolDefaults>('drawing-tools:' + canonicalDrawingToolId(toolId)) ?? {}
}

function isPositionTool(toolId: string): toolId is PositionToolId {
  return toolId === 'long_position' || toolId === 'short_position'
}

export function getPositionToolSettings(toolId: PositionToolId): PositionSettingsForm {
  return { ...DEFAULT_POSITION_TOOL_SETTINGS, ...toolDefaults(toolId).position, entryPrice: 0, stopPrice: 0, targetPrice: 0 }
}

export function getDrawingToolStyleDefaults(toolId: string) {
  return toolDefaults(toolId).style ?? {}
}

export function getDrawingToolContentDefaults(toolId: string): { text?: string; name?: string } {
  const { text, name } = toolDefaults(toolId)
  return { text, name }
}

export async function saveDrawingToolSettingsToServer(toolId: string, values: DrawingSettingsForm) {
  const key = canonicalDrawingToolId(toolId)
  const style = { ...values.style }
  const settings: Record<string, unknown> = { style, text: values.text, name: values.name }
  if (isPositionTool(key)) {
    const previous = getPositionToolSettings(key)
    settings.position = {
      stopPercent: values.stopPercent, targetPercent: values.targetPercent,
      accountSize: values.accountSize, riskPercent: values.riskPercent,
      leverage: values.leverage, lotSize: values.lotSize,
      stopColor: style.stopColor ?? previous.stopColor,
      targetColor: style.targetColor ?? previous.targetColor,
      stopTransparency: Number(style.stopTransparency ?? previous.stopTransparency),
      targetTransparency: Number(style.targetTransparency ?? previous.targetTransparency),
      showStats: style.showStats === true, compactStats: style.compactStats === true,
    }
  }
  await saveChartSettings('drawing-tools:' + key, settings)
}

export function buildDrawingSettingsForm(args: {
  toolId: string;
  kind: DrawingKind;
  mode: "tool" | "drawing";
  drawing?: Drawing;
  minMove?: number;
}): DrawingSettingsForm {
  const key = canonicalDrawingToolId(args.toolId);
  const factoryStyle = factoryStyleFor(args.kind);
  const style: DrawingStyle = {
    ...factoryStyle,
    color: "#f0b90b",
    width: 2,
    lineStyle: "solid",
    textColor: factoryStyle.textColor ?? "#ffffff",
    fontSize: factoryStyle.fontSize ?? 14,
    backgroundColor: factoryStyle.backgroundColor ?? factoryStyle.color ?? "#f0b90b",
    fillBackground: factoryStyle.fillBackground ?? false,
    transparency: factoryStyle.transparency ?? 80,
    showPriceLabels: factoryStyle.showPriceLabels ?? true,
    showTime: factoryStyle.showTime ?? true,
    showStats: factoryStyle.showStats ?? false,
    extendLeft: factoryStyle.extendLeft ?? false,
    extendRight: factoryStyle.extendRight ?? false,
    showMiddlePoint: factoryStyle.showMiddlePoint ?? false,
    bold: factoryStyle.bold ?? false,
    italic: factoryStyle.italic ?? false,
    drawBorder: factoryStyle.drawBorder ?? false,
    wordWrap: factoryStyle.wordWrap ?? false,
    ...(args.mode === "drawing" ? args.drawing?.style : getDrawingToolStyleDefaults(key)),
  };
  const positionTool = isPositionTool(key);
  const position = positionTool ? getPositionToolSettings(key) : null;
  if (position) {
    style.stopColor ??= position.stopColor;
    style.targetColor ??= position.targetColor;
    style.stopTransparency ??= position.stopTransparency;
    style.targetTransparency ??= position.targetTransparency;
    style.accountSize ??= position.accountSize;
    style.riskPercent ??= position.riskPercent;
    style.leverage ??= position.leverage;
    style.lotSize ??= position.lotSize;
    style.showStats ??= position.showStats;
    style.compactStats ??= position.compactStats;
  }
  const prices = position && args.drawing
    ? positionPrices(args.drawing, args.minMove ?? 0.01)
    : { entryPrice: 0, stopPrice: 0, targetPrice: 0 };

  return {
    style,
    text: args.mode === "drawing" ? String(args.drawing?.text ?? "") : String(toolDefaults(key).text ?? ""),
    name: args.mode === "drawing" ? String(args.drawing?.name ?? "") : String(toolDefaults(key).name ?? ""),
    points: args.drawing?.points.map(point => ({
      time: drawingTimeInSeconds(point.time),
      price: point.price,
    })) ?? [],
    ...prices,
    stopPercent: position?.stopPercent ?? 0.5,
    targetPercent: position?.targetPercent ?? 1,
    accountSize: Number(style.accountSize ?? position?.accountSize ?? 1000),
    riskPercent: Number(style.riskPercent ?? position?.riskPercent ?? 25),
    leverage: Number(style.leverage ?? position?.leverage ?? 10000),
    lotSize: Number(style.lotSize ?? position?.lotSize ?? 1),
  };
}
