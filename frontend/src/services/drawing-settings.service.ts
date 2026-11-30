import { factoryStyleFor, type DrawingKind, type DrawingStyle } from 'lightweight-charts-drawing'
import { saveChartSettings, syncChartSettings } from './chart-settings.service'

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

const POSITION_STORAGE_KEY = "trade:position-tool-settings:v1";
const DRAWING_STORAGE_KEY = "trade:drawing-tool-settings:v1";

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

function readRecord(key: string): Record<string, any> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, any>
      : {};
  } catch {
    return {};
  }
}

function writeRecord(key: string, value: Record<string, any>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error("[drawing-settings] could not save settings", error);
    throw new Error("ذخیره تنظیمات در مرورگر ناموفق بود.");
  }
}

function isPositionTool(toolId: string): toolId is PositionToolId {
  return toolId === "long_position" || toolId === "short_position";
}

export function getPositionToolSettings(toolId: PositionToolId): PositionSettingsForm {
  const saved = readRecord(POSITION_STORAGE_KEY)[toolId] ?? {};
  return {
    ...DEFAULT_POSITION_TOOL_SETTINGS,
    ...saved,
    entryPrice: 0,
    stopPrice: 0,
    targetPrice: 0,
  };
}

export function savePositionToolSettings(
  toolId: PositionToolId,
  values: PositionSettingsForm,
): void {
  const all = readRecord(POSITION_STORAGE_KEY);
  all[toolId] = {
    stopPercent: values.stopPercent,
    targetPercent: values.targetPercent,
    accountSize: values.accountSize,
    riskPercent: values.riskPercent,
    leverage: values.leverage,
    lotSize: values.lotSize,
    stopColor: values.stopColor,
    targetColor: values.targetColor,
    stopTransparency: values.stopTransparency,
    targetTransparency: values.targetTransparency,
    showStats: values.showStats,
    compactStats: values.compactStats,
  };
  writeRecord(POSITION_STORAGE_KEY, all);
}

export function getDrawingToolStyleDefaults(toolIdOrKind: string): Record<string, any> {
  const key = canonicalDrawingToolId(toolIdOrKind);
  const saved = readRecord(DRAWING_STORAGE_KEY)[key];
  return saved?.style && typeof saved.style === "object" ? saved.style : {};
}

export function saveDrawingToolSettings(
  toolId: string,
  values: DrawingSettingsForm,
): void {
  const key = canonicalDrawingToolId(toolId);
  const all = readRecord(DRAWING_STORAGE_KEY);
  all[key] = {
    style: { ...(values.style ?? {}) },
    ...(values.text ? { text: values.text } : {}),
    ...(values.name ? { name: values.name } : {}),
  };
  writeRecord(DRAWING_STORAGE_KEY, all);

  if (isPositionTool(key)) {
    const position = getPositionToolSettings(key);
    savePositionToolSettings(key, {
      ...position,
      stopPercent: values.stopPercent,
      targetPercent: values.targetPercent,
      accountSize: values.accountSize,
      riskPercent: values.riskPercent,
      leverage: values.leverage,
      lotSize: values.lotSize,
      stopColor: values.style.stopColor ?? position.stopColor,
      targetColor: values.style.targetColor ?? position.targetColor,
      stopTransparency: Number(values.style.stopTransparency ?? position.stopTransparency),
      targetTransparency: Number(values.style.targetTransparency ?? position.targetTransparency),
      showStats: values.style.showStats === true,
      compactStats: values.style.compactStats === true,
      entryPrice: 0,
      stopPrice: 0,
      targetPrice: 0,
    });
  }
}


const DRAWING_TOOL_SETTINGS_API = "/api/drawing-tool-settings";
const PENDING_SETTINGS_SYNC_KEY = "trade:drawing-tool-settings-pending:v1";

function buildToolSettingsPayload(toolId: string): Record<string, any> {
  const key = canonicalDrawingToolId(toolId);
  const saved = readRecord(DRAWING_STORAGE_KEY)[key] ?? {};
  const position = isPositionTool(key) ? getPositionToolSettings(key) : null;

  return {
    style: { ...(saved.style ?? {}) },
    ...(typeof saved.text === "string" ? { text: saved.text } : {}),
    ...(typeof saved.name === "string" ? { name: saved.name } : {}),
    ...(position ? {
      position: {
        stopPercent: position.stopPercent,
        targetPercent: position.targetPercent,
        accountSize: position.accountSize,
        riskPercent: position.riskPercent,
        leverage: position.leverage,
        lotSize: position.lotSize,
        stopColor: position.stopColor,
        targetColor: position.targetColor,
        stopTransparency: position.stopTransparency,
        targetTransparency: position.targetTransparency,
        showStats: position.showStats,
        compactStats: position.compactStats,
      },
    } : {}),
  };
}

async function putToolSettings(toolId: string, settings: Record<string, any>): Promise<void> {
  const response = await fetch(`${DRAWING_TOOL_SETTINGS_API}/${encodeURIComponent(canonicalDrawingToolId(toolId))}`, {
    method: "PUT",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ settings }),
  });

  if (!response.ok) {
    throw new Error(`ذخیره تنظیمات در بک‌اند ناموفق بود (${response.status}).`);
  }
}

/**
 * Loads server defaults into the local cache before DrawingManager starts.
 * Older localStorage-only settings are uploaded once, so upgrading the app
 * does not discard settings already saved by the user.
 */
export async function syncDrawingToolSettingsFromServer(): Promise<void> {
  if (typeof window === "undefined") return;

  const response = await fetch(DRAWING_TOOL_SETTINGS_API, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`دریافت تنظیمات ابزارها از بک‌اند ناموفق بود (${response.status}).`);
  }

  const payload = await response.json() as {
    settings?: Array<{ tool_id?: string; settings?: Record<string, any> }>;
  };
  const remoteRows = Array.isArray(payload.settings) ? payload.settings : [];
  const drawingSettings = readRecord(DRAWING_STORAGE_KEY);
  const positionSettings = readRecord(POSITION_STORAGE_KEY);
  const pending = readRecord(PENDING_SETTINGS_SYNC_KEY);
  const remoteKeys = new Set<string>();

  for (const row of remoteRows) {
    if (!row || typeof row.tool_id !== "string" || !row.settings || typeof row.settings !== "object") continue;

    const key = canonicalDrawingToolId(row.tool_id);
    remoteKeys.add(key);

    // An unsynchronized local edit wins over the older server snapshot.
    if (pending[key] === true) continue;

    const remote = row.settings;
    drawingSettings[key] = {
      style: remote.style && typeof remote.style === "object" && !Array.isArray(remote.style)
        ? { ...remote.style }
        : {},
      ...(typeof remote.text === "string" ? { text: remote.text } : {}),
      ...(typeof remote.name === "string" ? { name: remote.name } : {}),
    };

    if (isPositionTool(key) && remote.position && typeof remote.position === "object") {
      positionSettings[key] = {
        ...DEFAULT_POSITION_TOOL_SETTINGS,
        ...remote.position,
      };
    }
  }

  writeRecord(DRAWING_STORAGE_KEY, drawingSettings);
  writeRecord(POSITION_STORAGE_KEY, positionSettings);

  // Upload legacy local defaults that have no server record, plus edits queued
  // while the backend was unavailable.
  const localKeys = new Set([
    ...Object.keys(drawingSettings).map(canonicalDrawingToolId),
    ...Object.keys(positionSettings).map(canonicalDrawingToolId),
    ...Object.keys(pending).filter(key => pending[key] === true),
  ]);

  for (const key of localKeys) {
    if (remoteKeys.has(key) && pending[key] !== true) continue;

    const document = buildToolSettingsPayload(key);
    await putToolSettings(key, document);
    await saveChartSettings(`drawing-tools:${key}`, document);
    delete pending[key];
  }

  writeRecord(PENDING_SETTINGS_SYNC_KEY, pending);

  // Read the unified settings store as the canonical persistence layer.
  // Keep the legacy endpoint/cache synchronized during the migration.
  await syncChartSettings((settingKey, document) => {
    if (!settingKey.startsWith("drawing-tools:")) return;
    const key = canonicalDrawingToolId(settingKey.slice("drawing-tools:".length));
    const remote = document.settings as Record<string, any>;
    if (!remote || typeof remote !== "object" || Array.isArray(remote)) return;
    drawingSettings[key] = {
      style: remote.style && typeof remote.style === "object" ? { ...remote.style } : {},
      ...(typeof remote.text === "string" ? { text: remote.text } : {}),
      ...(typeof remote.name === "string" ? { name: remote.name } : {}),
    };
    if (isPositionTool(key) && remote.position && typeof remote.position === "object") {
      positionSettings[key] = { ...DEFAULT_POSITION_TOOL_SETTINGS, ...remote.position };
    }
  });
  writeRecord(DRAWING_STORAGE_KEY, drawingSettings);
  writeRecord(POSITION_STORAGE_KEY, positionSettings);

  // Migrate any legacy tool documents that do not yet exist in the shared store.
  for (const key of localKeys) {
    await saveChartSettings(`drawing-tools:${key}`, buildToolSettingsPayload(key));
  }
}

/**
 * Persists tool defaults locally first, then to the backend.
 * Failed requests remain queued and are retried during the next startup sync.
 */
export async function saveDrawingToolSettingsToServer(
  toolId: string,
  values: DrawingSettingsForm,
): Promise<void> {
  const key = canonicalDrawingToolId(toolId);
  saveDrawingToolSettings(key, values);

  const pending = readRecord(PENDING_SETTINGS_SYNC_KEY);
  pending[key] = true;
  writeRecord(PENDING_SETTINGS_SYNC_KEY, pending);

  try {
    await putToolSettings(key, buildToolSettingsPayload(key));
    delete pending[key];
    writeRecord(PENDING_SETTINGS_SYNC_KEY, pending);
  } catch {
    writeRecord(PENDING_SETTINGS_SYNC_KEY, pending);
    throw new Error("تنظیمات در مرورگر ذخیره شد، اما همگام‌سازی با بک‌اند انجام نشد. با راه‌اندازی دوباره برنامه، همگام‌سازی مجدداً تلاش می‌شود.");
  }
}

export function getDrawingToolContentDefaults(toolIdOrKind: string): { text?: string; name?: string } {
  const saved = readRecord(DRAWING_STORAGE_KEY)[canonicalDrawingToolId(toolIdOrKind)];
  return {
    ...(typeof saved?.text === "string" && saved.text ? { text: saved.text } : {}),
    ...(typeof saved?.name === "string" && saved.name ? { name: saved.name } : {}),
  };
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
    text: args.mode === "drawing" ? String(args.drawing?.text ?? "") : String(readRecord(DRAWING_STORAGE_KEY)[key]?.text ?? ""),
    name: args.mode === "drawing" ? String(args.drawing?.name ?? "") : String(readRecord(DRAWING_STORAGE_KEY)[key]?.name ?? ""),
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
