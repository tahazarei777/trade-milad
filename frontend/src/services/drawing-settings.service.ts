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

const STORAGE_KEY = "trade:position-tool-settings:v1";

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

function readAll(): Record<string, Partial<PositionToolSettings>> {
  if (typeof window === "undefined") return {};

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? parsed as Record<string, Partial<PositionToolSettings>>
      : {};
  } catch {
    return {};
  }
}

export function getPositionToolSettings(toolId: PositionToolId): PositionSettingsForm {
  const saved = readAll()[toolId] ?? {};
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
  if (typeof window === "undefined") return;

  const all = readAll();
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

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (error) {
    console.error("[drawing-settings] could not save tool defaults", error);
    throw new Error("ذخیره تنظیمات پیش‌فرض در مرورگر ناموفق بود.");
  }
}
