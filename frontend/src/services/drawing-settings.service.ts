import { factoryStyleFor, type DrawingKind, type DrawingStyle } from 'lightweight-charts-drawing'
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

export function drawingKindFromToolId(toolId: string): string {
  const aliases: Record<string, string> = {
    line: "trend-line",
    segment: "trend-line",
    measure: "price-range",
    date_price_range: "date-and-price-range",
  };
  const id = String(toolId ?? "").trim();
  return aliases[id] ?? id.replace(/_/g, "-");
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
  kind: string;
  mode: "tool" | "drawing";
  drawing?: {
    style?: Record<string, any>;
    text?: string;
    name?: string;
    points?: Array<{ time: number | string; price: number }>;
  };
}): DrawingSettingsForm {
  const key = canonicalDrawingToolId(args.toolId);
  const defaults = getDrawingToolStyleDefaults(key);
  const factoryStyle = factoryStyleFor(args.kind as DrawingKind);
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
    ...defaults,
    ...(args.mode === "drawing" ? args.drawing?.style ?? {} : {}),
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
  const entryPrice = Number(args.drawing?.points?.[0]?.price ?? 0);
  const stopLevel = Number(style.stopLevel ?? (entryPrice > 0 ? entryPrice * (position?.stopPercent ?? 0.5) / 100 : 0));
  const profitLevel = Number(style.profitLevel ?? (entryPrice > 0 ? entryPrice * (position?.targetPercent ?? 1) / 100 : 0));
  const direction = key === "long_position" ? "long" : "short";

  return {
    style,
    text: args.mode === "drawing" ? String(args.drawing?.text ?? "") : String(toolDefaults(key).text ?? ""),
    name: args.mode === "drawing" ? String(args.drawing?.name ?? "") : String(toolDefaults(key).name ?? ""),
    entryPrice,
    stopPrice: entryPrice > 0 ? (direction === "long" ? entryPrice - stopLevel : entryPrice + stopLevel) : 0,
    targetPrice: entryPrice > 0 ? (direction === "long" ? entryPrice + profitLevel : entryPrice - profitLevel) : 0,
    stopPercent: position?.stopPercent ?? 0.5,
    targetPercent: position?.targetPercent ?? 1,
    accountSize: Number(style.accountSize ?? position?.accountSize ?? 1000),
    riskPercent: Number(style.riskPercent ?? position?.riskPercent ?? 25),
    leverage: Number(style.leverage ?? position?.leverage ?? 10000),
    lotSize: Number(style.lotSize ?? position?.lotSize ?? 1),
  };
}
