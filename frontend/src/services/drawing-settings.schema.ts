import {
  factoryStyleFor,
  findOverlaySpec,
  type DrawingKind,
  type DrawingStyle,
} from "lightweight-charts-drawing";
import { isPositionKind, type DrawingSettingsForm } from "./drawing-settings.service";

export type DrawingSettingsFieldType =
  | "color"
  | "number"
  | "boolean"
  | "select"
  | "text"
  | "datetime"
  | "opacity";

export interface DrawingSettingsOption {
  label: string;
  value: string | number;
}

export interface DrawingSettingsField {
  key: string;
  label: string;
  type: DrawingSettingsFieldType;
  min?: number;
  max?: number;
  step?: number | "any";
  options?: DrawingSettingsOption[];
}

export interface DrawingSettingsTab {
  id: string;
  label: string;
  fields: DrawingSettingsField[];
}

const LINE_STYLE_OPTIONS: DrawingSettingsOption[] = [
  { label: "پیوسته", value: "solid" },
  { label: "خط‌چین", value: "dashed" },
  { label: "نقطه‌چین", value: "dotted" },
];

const CHANNEL_KINDS = new Set([
  "parallel-channel",
  "disjoint-channel",
  "flat-top-bottom",
  "fib-channel",
]);

const PITCHFORK_KINDS = new Set([
  "pitchfork",
  "schiff-pitchfork",
  "modified-schiff-pitchfork",
  "inside-pitchfork",
]);

const TEXT_KINDS = new Set([
  "text",
  "note",
  "pin",
  "comment",
  "signpost",
  "callout",
]);

const RANGE_KINDS = new Set([
  "price-range",
  "date-range",
  "date-and-price-range",
]);

function hasStyleKey(style: DrawingStyle | null, key: keyof DrawingStyle): boolean {
  return style !== null && Object.prototype.hasOwnProperty.call(style, key);
}

function booleanField(key: string, label: string): DrawingSettingsField {
  return { key, label, type: "boolean" };
}

function colorField(key: string, label: string): DrawingSettingsField {
  return { key, label, type: "color" };
}

function numberField(
  key: string,
  label: string,
  min: number,
  max: number,
  step: number | "any" = 1,
): DrawingSettingsField {
  return { key, label, type: "number", min, max, step };
}

function addLevelFields(
  fields: DrawingSettingsField[],
  path: "levels" | "vLevels",
  levels: NonNullable<DrawingStyle["levels"]>,
): void {
  levels.forEach((level, index) => {
    const label = typeof level.label === "string" && level.label.length
      ? level.label
      : typeof level.coeff === "number"
        ? String(level.coeff)
        : String(index + 1);
    const prefix = `style.${path}.${index}`;

    fields.push(
      booleanField(`${prefix}.visible`, `سطح ${label} ـ نمایش`),
      colorField(`${prefix}.color`, `سطح ${label} ـ رنگ`),
      numberField(`${prefix}.coeff`, `سطح ${label} ـ مقدار`, -100000, 100000, 0.001),
    );
  });
}

function buildAppearanceFields(
  kind: string,
  factoryStyle: DrawingStyle | null,
  initialWidth: number,
): DrawingSettingsField[] {
  const fields: DrawingSettingsField[] = [
    colorField("style.color", "رنگ اصلی"),
    numberField("style.width", "ضخامت خط", 1, Math.max(10, initialWidth), 1),
    {
      key: "style.lineStyle",
      label: "نوع خط",
      type: "select",
      options: LINE_STYLE_OPTIONS,
    },
  ];

  if (hasStyleKey(factoryStyle, "fillBackground")) {
    fields.push(booleanField("style.fillBackground", "نمایش ناحیه داخلی"));
  }
  if (
    hasStyleKey(factoryStyle, "backgroundColor") ||
    hasStyleKey(factoryStyle, "fillBackground")
  ) {
    fields.push(colorField("style.backgroundColor", "رنگ پس‌زمینه"));
  }
  if (hasStyleKey(factoryStyle, "transparency")) {
    fields.push({
      key: "style.transparency",
      label: "شفافیت",
      type: "opacity",
      min: 0,
      max: 100,
      step: 1,
    });
  }

  if (hasStyleKey(factoryStyle, "showPriceLabels") || RANGE_KINDS.has(kind) || kind === "info-line") {
    fields.push(booleanField("style.showPriceLabels", "نمایش برچسب قیمت"));
  }
  if (hasStyleKey(factoryStyle, "showTime")) {
    fields.push(booleanField("style.showTime", "نمایش زمان"));
  }

  if (kind === "info-line") {
    fields.push(
      booleanField("style.showStats", "نمایش آمار"),
      booleanField("style.showPriceRange", "نمایش تغییر قیمت"),
      booleanField("style.showPercentPriceRange", "نمایش درصد تغییر"),
      booleanField("style.showPipsPriceRange", "نمایش پیپ"),
      booleanField("style.showBarsRange", "نمایش تعداد کندل"),
      booleanField("style.showDateTimeRange", "نمایش بازه زمانی"),
      booleanField("style.showDistance", "نمایش فاصله"),
      booleanField("style.showAngle", "نمایش زاویه"),
    );
  } else if (kind === "price-range") {
    fields.push(
      booleanField("style.showPriceRange", "نمایش تغییر قیمت"),
      booleanField("style.showPercentPriceRange", "نمایش درصد تغییر"),
      booleanField("style.showPipsPriceRange", "نمایش پیپ"),
    );
  } else if (kind === "date-range") {
    fields.push(
      booleanField("style.showBarsRange", "نمایش تعداد کندل"),
      booleanField("style.showDateTimeRange", "نمایش بازه زمانی"),
      booleanField("style.showVolume", "نمایش حجم"),
    );
  } else if (kind === "date-and-price-range") {
    fields.push(
      booleanField("style.showPriceRange", "نمایش تغییر قیمت"),
      booleanField("style.showPercentPriceRange", "نمایش درصد تغییر"),
      booleanField("style.showPipsPriceRange", "نمایش پیپ"),
      booleanField("style.showBarsRange", "نمایش تعداد کندل"),
      booleanField("style.showDateTimeRange", "نمایش بازه زمانی"),
      booleanField("style.showVolume", "نمایش حجم"),
    );
  }

  if (RANGE_KINDS.has(kind)) {
    fields.push(
      { key: "style.text", label: "متن سفارشی", type: "text" },
      colorField("style.customTextColor", "رنگ متن سفارشی"),
      numberField("style.customTextSize", "اندازه متن سفارشی", 8, 72, 1),
      booleanField("style.customTextBold", "متن ضخیم"),
      booleanField("style.customTextItalic", "متن مورب"),
    );
  }

  if (kind === "long-position" || kind === "short-position") {
    fields.push(
      colorField("style.stopColor", "رنگ حد ضرر"),
      { key: "style.stopTransparency", label: "شفافیت حد ضرر", type: "opacity", min: 0, max: 100, step: 1 },
      colorField("style.targetColor", "رنگ حد سود"),
      { key: "style.targetTransparency", label: "شفافیت حد سود", type: "opacity", min: 0, max: 100, step: 1 },
      booleanField("style.showStats", "نمایش آمار موقعیت"),
      booleanField("style.compactStats", "نمایش فشرده آمار"),
    );
  }

  return fields;
}

function buildTextFields(
  kind: string,
  factoryStyle: DrawingStyle | null,
): DrawingSettingsField[] {
  if (kind === "price-note") {
    return [
      { key: "name", label: "نام شکل", type: "text" },
      colorField("style.priceLabelTextColor", "رنگ متن برچسب قیمت"),
      numberField("style.priceLabelFontSize", "اندازه متن برچسب قیمت", 8, 72, 1),
      booleanField("style.priceLabelBold", "متن ضخیم"),
      booleanField("style.priceLabelItalic", "متن مورب"),
      colorField("style.priceLabelBackgroundColor", "رنگ پس‌زمینه برچسب"),
      colorField("style.priceLabelBorderColor", "رنگ حاشیه برچسب"),
    ];
  }

  if (!TEXT_KINDS.has(kind)) return [];

  const fields: DrawingSettingsField[] = [
    { key: "text", label: "متن", type: "text" },
    { key: "name", label: "نام شکل", type: "text" },
  ];

  if (hasStyleKey(factoryStyle, "fontSize")) {
    fields.push(numberField("style.fontSize", "اندازه متن", 8, 144, 1));
  }

  if (kind === "text" || kind === "note" || kind === "pin" || kind === "signpost" || kind === "callout") {
    fields.push(
      booleanField("style.bold", "متن ضخیم"),
      booleanField("style.italic", "متن مورب"),
    );
  }

  if (hasStyleKey(factoryStyle, "textColor")) {
    fields.push(colorField("style.textColor", "رنگ متن"));
  } else if (kind === "text") {
    fields.push(colorField("style.color", "رنگ متن"));
  }

  if (hasStyleKey(factoryStyle, "backgroundColor")) {
    fields.push(colorField("style.backgroundColor", "رنگ پس‌زمینه"));
  }

  if (hasStyleKey(factoryStyle, "drawBorder") || kind === "note") {
    fields.push(booleanField("style.drawBorder", "نمایش حاشیه"));
  }
  if (hasStyleKey(factoryStyle, "borderColor") || kind === "note") {
    fields.push(colorField("style.borderColor", "رنگ حاشیه"));
  }
  if (kind === "text" || kind === "callout") {
    fields.push(
      booleanField("style.wordWrap", "شکستن خودکار متن"),
      numberField("style.wordWrapWidth", "عرض متن", 40, 1000, 1),
    );
  }
  if (kind === "signpost") {
    fields.push(
      colorField("style.plateColor", "رنگ نشان"),
      booleanField("style.showImage", "نمایش نشان تصویری"),
      numberField("style.signpostPosition", "موقعیت نشان (%)", -100, 100, 1),
    );
  }

  return fields;
}

function buildInputFields(
  mode: "tool" | "drawing",
): DrawingSettingsField[] {
  const priceFields: DrawingSettingsField[] = mode === "tool"
    ? [
        numberField("stopPercent", "فاصله حد ضرر از ورود (%)", 0, 100000, "any"),
        numberField("targetPercent", "فاصله حد سود از ورود (%)", 0, 100000, "any"),
      ]
    : [
        { key: "entryPrice", label: "قیمت ورود", type: "number" },
        { key: "stopPrice", label: "حد ضرر (SL)", type: "number" },
        { key: "targetPrice", label: "حد سود (TP)", type: "number" },
      ];

  return [
    ...priceFields,
    numberField("accountSize", "سرمایه حساب", 0, 1_000_000_000_000, "any"),
    numberField("riskPercent", "ریسک حساب (%)", 0, 100, "any"),
    numberField("leverage", "اهرم", 0, 1_000_000, "any"),
    numberField("lotSize", "اندازه هر واحد (Lot size)", 0, 1_000_000_000, "any"),
  ];
}

function buildCoordinateFields(kind: string, pointCount: number): DrawingSettingsField[] {
  const position = isPositionKind(kind);
  const fields: DrawingSettingsField[] = [];
  for (let index = 0; index < pointCount; index++) {
    const prefix = `points.${index}`;
    const point = pointCount === 1 ? "نقطهٔ مرجع" : `نقطهٔ ${index + 1}`;
    const time = position ? (index === 0 ? "زمان ورود" : "زمان پایان") : `زمان ${point}`;
    fields.push({ key: `${prefix}.time`, label: `${time} (UTC)`, type: "datetime" });
    if (!position && kind !== "vertical-line") {
      const price = kind === "horizontal-line" || kind === "horizontal-ray" ? "قیمت خط" : `قیمت ${point}`;
      fields.push({ key: `${prefix}.price`, label: price, type: "number" });
    }
  }
  return fields;
}

export function buildDrawingSettingsTabs(
  kind: string,
  mode: "tool" | "drawing",
  values: DrawingSettingsForm,
  initialWidth: number,
): DrawingSettingsTab[] {
  const overlaySpec = findOverlaySpec(kind);
  const factoryStyle = overlaySpec
    ? factoryStyleFor(kind as DrawingKind)
    : null;
  const tabs: DrawingSettingsTab[] = [];
  if (isPositionKind(kind)) {
    tabs.push({
      id: "inputs",
      label: "ورودی‌ها",
      fields: buildInputFields(mode),
    });
  }

  if (mode === "drawing" && !overlaySpec?.freehand && !overlaySpec?.variableLength) {
    tabs.push({
      id: "coordinates",
      label: "مختصات",
      fields: buildCoordinateFields(kind, values.points.length),
    });
  }

  tabs.push({
    id: "style",
    label: "ظاهر",
    fields: buildAppearanceFields(kind, factoryStyle, initialWidth),
  });

  const levels = values.style.levels;
  const verticalLevels = values.style.vLevels;
  const levelFields: DrawingSettingsField[] = [];

  if (Array.isArray(levels)) {
    addLevelFields(levelFields, "levels", levels);
  }
  if (Array.isArray(verticalLevels) && kind === "fib-speed-resistance-fan") {
    addLevelFields(levelFields, "vLevels", verticalLevels);
  }
  if (levelFields.length > 0) {
    tabs.push({ id: "levels", label: "سطوح", fields: levelFields });
  }

  if (CHANNEL_KINDS.has(kind)) {
    tabs.push({
      id: "extend",
      label: "گسترش",
      fields: [
        booleanField("style.extendLeft", "امتداد به سمت چپ"),
        booleanField("style.extendRight", "امتداد به سمت راست"),
      ],
    });
  } else if (PITCHFORK_KINDS.has(kind)) {
    tabs.push({
      id: "extend",
      label: "گسترش",
      fields: [booleanField("style.extendLines", "امتداد خطوط به سمت چپ")],
    });
  } else if (
    hasStyleKey(factoryStyle, "extendLeft") ||
    hasStyleKey(factoryStyle, "extendRight")
  ) {
    tabs.push({
      id: "extend",
      label: "گسترش",
      fields: [
        booleanField("style.extendLeft", "امتداد به سمت چپ"),
        booleanField("style.extendRight", "امتداد به سمت راست"),
      ],
    });
  }

  const textFields = buildTextFields(kind, factoryStyle);
  if (textFields.length > 0) {
    tabs.push({
      id: "text",
      label: kind === "price-note" ? "برچسب قیمت" : "متن",
      fields: textFields,
    });
  }

  return tabs.filter(tab => tab.fields.length > 0);
}
