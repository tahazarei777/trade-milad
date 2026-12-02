<template>
  <Teleport to="body">
    <div class="settings-backdrop" @click.self="close">
      <section
        ref="dialog"
        class="settings-dialog"
        role="dialog"
        aria-modal="true"
        :aria-label="dialogTitle"
        :aria-busy="saving"
        tabindex="-1"
        dir="rtl"
        @keydown.stop
        @keydown.esc.prevent="close"
      >
        <form class="settings-form" novalidate @submit.prevent="save">
          <header class="dialog-header">
            <strong>{{ dialogTitle }}</strong>
            <button
              class="close-button"
              type="button"
              aria-label="بستن"
              :disabled="saving"
              @click="close"
            >
              <UiIcon name="close" :size="18" />
            </button>
          </header>

          <nav class="settings-tabs" aria-label="دسته‌بندی تنظیمات">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              :class="{ active: activeTab === tab.id, invalid: tab.fields.some(field => fieldErrors[field.key]) }"
              :aria-pressed="activeTab === tab.id"
              @click="activeTab = tab.id"
            >
              {{ tab.label }}
            </button>
          </nav>

          <div class="dialog-content" :inert="saving">
            <section
              v-if="selectedTab"
              :key="selectedTab.id"
              class="settings-section"
              :class="{ 'settings-section--coordinates': selectedTab.id === 'coordinates' }"
              :aria-label="selectedTab.label"
            >
              <label
                v-for="field in selectedTab.fields"
                :key="field.key"
                class="field"
                :class="{ 'field--boolean': field.type === 'boolean' }"
              >
                <template v-if="field.type === 'boolean'">
                  <span class="field-label">{{ field.label }}</span>
                  <input
                    type="checkbox"
                    :checked="Boolean(getFieldValue(field.key))"
                    @change="updateFromEvent(field, $event)"
                  />
                </template>

                <template v-else>
                  <span class="field-label">
                    {{ field.label }}
                    <span
                      v-if="field.type === 'opacity'"
                      class="field-value"
                    >
                      {{ getFieldValue(field.key) }}٪
                    </span>
                    <span
                      v-else-if="field.key === 'style.width'"
                      class="field-value"
                    >
                      {{ getFieldValue(field.key) }} px
                    </span>
                  </span>

                  <input
                    v-if="field.type === 'color'"
                    type="color"
                    class="color-input"
                    :value="colorInputValue(field.key)"
                    @input="updateFromEvent(field, $event)"
                  />

                  <input
                    v-else-if="field.type === 'number'"
                    type="number"
                    dir="ltr"
                    inputmode="decimal"
                    :min="field.min"
                    :max="field.max"
                    :step="field.step ?? 'any'"
                    :value="inputValue(field.key)"
                    :aria-invalid="Boolean(fieldErrors[field.key])"
                    @input="updateFromEvent(field, $event)"
                  />

                  <input
                    v-else-if="field.type === 'datetime'"
                    type="datetime-local"
                    dir="ltr"
                    step="0.001"
                    :value="dateTimeValue(field.key)"
                    :aria-invalid="Boolean(fieldErrors[field.key])"
                    @input="updateFromEvent(field, $event)"
                  />

                  <input
                    v-else-if="field.type === 'opacity'"
                    type="range"
                    class="range-input"
                    :min="field.min ?? 0"
                    :max="field.max ?? 100"
                    :step="field.step ?? 1"
                    :value="inputValue(field.key)"
                    :aria-invalid="Boolean(fieldErrors[field.key])"
                    @input="updateFromEvent(field, $event)"
                  />

                  <select
                    v-else-if="field.type === 'select'"
                    :value="String(getFieldValue(field.key) ?? '')"
                    @change="updateFromEvent(field, $event)"
                  >
                    <option
                      v-for="option in field.options ?? []"
                      :key="String(option.value)"
                      :value="String(option.value)"
                    >
                      {{ option.label }}
                    </option>
                  </select>

                  <textarea
                    v-else-if="field.type === 'text' && field.key === 'text'"
                    rows="4"
                    maxlength="2000"
                    :value="String(getFieldValue(field.key) ?? '')"
                    @input="updateFromEvent(field, $event)"
                  />

                  <input
                    v-else
                    type="text"
                    :maxlength="field.key === 'name' ? 80 : undefined"
                    :value="String(getFieldValue(field.key) ?? '')"
                    @input="updateFromEvent(field, $event)"
                  />
                </template>

                <small
                  v-if="fieldErrors[field.key]"
                  class="field-error"
                  role="alert"
                >
                  {{ fieldErrors[field.key] }}
                </small>
              </label>

              <div v-if="selectedTab.id === 'inputs' && rewardRisk" class="position-ratio">
                <span>نسبت سود به ضرر</span>
                <bdi>{{ rewardRisk }}</bdi>
              </div>
            </section>
          </div>

          <p v-if="saveError" class="save-error" role="alert">{{ saveError }}</p>
          <footer class="dialog-footer">
            <button
              class="cancel-button"
              type="button"
              :disabled="saving"
              @click="close"
            >
              انصراف
            </button>
            <button
              class="save-button"
              type="submit"
              :disabled="hasErrors || saving"
            >
              {{ saving ? 'در حال ذخیره…' : 'ذخیره تنظیمات' }}
            </button>
          </footer>
        </form>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, toRaw, watch } from "vue";
import {
  buildDrawingSettingsTabs,
  type DrawingSettingsField,
} from "../services/drawing-settings.schema";
import { isPositionKind, positionPriceErrors, type DrawingSettingsForm } from "../services/drawing-settings.service";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{
  mode: "tool" | "drawing";
  kind: string;
  toolLabel: string;
  initialValues: DrawingSettingsForm;
  saving: boolean;
  saveError: string;
}>();

const emit = defineEmits<{
  (event: "close"): void;
  (event: "save", values: DrawingSettingsForm): void;
}>();

type MutableContainer = Record<string, unknown> | unknown[];

const dialog = ref<HTMLElement | null>(null);
const form = reactive<DrawingSettingsForm>(structuredClone(toRaw(props.initialValues)));
const activeTab = ref("");
const tabs = computed(() => buildDrawingSettingsTabs(
  props.kind,
  props.mode,
  form,
  props.initialValues.style.width,
));
const selectedTab = computed(() => tabs.value.find(tab => tab.id === activeTab.value));
const dialogTitle = computed(() => props.mode === "tool"
  ? `تنظیمات پیش‌فرض ${props.toolLabel}`
  : `تنظیمات ${props.toolLabel}`);

onMounted(() => dialog.value?.focus());

function isContainer(value: unknown): value is MutableContainer {
  return Array.isArray(value) || (value !== null && typeof value === "object");
}

function getPathValue(source: unknown, path: string): unknown {
  let current = source;

  for (const part of path.split(".")) {
    if (Array.isArray(current)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (current !== null && typeof current === "object") {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }

  return current;
}

function setPathValue(root: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".");
  let current: MutableContainer = root;

  parts.forEach((part, index) => {
    const arrayIndex = /^\d+$/.test(part) ? Number(part) : -1;
    const isLast = index === parts.length - 1;

    if (isLast) {
      if (Array.isArray(current) && arrayIndex >= 0) {
        current[arrayIndex] = value;
      } else if (!Array.isArray(current)) {
        current[part] = value;
      }
      return;
    }

    const nextPart = parts[index + 1];
    const nextShouldBeArray = /^\d+$/.test(nextPart);
    let existingChild: unknown;

    if (Array.isArray(current) && arrayIndex >= 0) {
      existingChild = current[arrayIndex];
    } else if (!Array.isArray(current)) {
      existingChild = current[part];
    } else {
      return;
    }

    let child: MutableContainer;
    if (isContainer(existingChild)) {
      child = existingChild;
    } else {
      child = nextShouldBeArray ? [] : {};
      if (Array.isArray(current) && arrayIndex >= 0) {
        current[arrayIndex] = child;
      } else if (!Array.isArray(current)) {
        current[part] = child;
      }
    }

    current = child;
  });
}

function getFieldValue(key: string): unknown {
  return getPathValue(form, key);
}

function inputValue(key: string): string | number {
  const value = getFieldValue(key);
  return typeof value === "number" || typeof value === "string" ? value : "";
}

function dateTimeValue(key: string): string {
  const time = getFieldValue(key);
  return typeof time === "number" && Number.isFinite(time)
    ? new Date(Math.round(time * 1000)).toISOString().slice(0, -1)
    : "";
}

function colorInputValue(key: string): string {
  const value = getFieldValue(key);
  if (typeof value !== "string") return "#f0b90b";

  const shortHex = value.match(/^#([0-9a-f]{3})$/i);
  if (shortHex) {
    const [red, green, blue] = shortHex[1];
    return `#${red}${red}${green}${green}${blue}${blue}`;
  }

  if (/^#[0-9a-f]{6}$/i.test(value)) return value;

  const rgb = value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
  if (rgb) {
    const channels = rgb.slice(1, 4).map(channel =>
      Math.max(0, Math.min(255, Number(channel))).toString(16).padStart(2, "0"),
    );
    return `#${channels.join("")}`;
  }

  return "#f0b90b";
}

function updateFromEvent(field: DrawingSettingsField, event: Event): void {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) return;

  let value: unknown;
  if (field.type === "boolean" && target instanceof HTMLInputElement) {
    value = target.checked;
  } else if (field.type === "datetime" && target instanceof HTMLInputElement) {
    value = Number.isFinite(target.valueAsNumber) ? target.valueAsNumber / 1000 : null;
  } else if ((field.type === "number" || field.type === "opacity") && target instanceof HTMLInputElement) {
    value = target.value === "" ? Number.NaN : target.valueAsNumber;
  } else {
    value = target.value;
  }

  setPathValue(form as unknown as Record<string, unknown>, field.key, value);
}

const fieldErrors = computed<Record<string, string>>(() => {
  const errors: Record<string, string> = {};

  for (const tab of tabs.value) {
    for (const field of tab.fields) {
      const value = getFieldValue(field.key);
      if (field.type === "datetime" && (typeof value !== "number" || !Number.isFinite(value))) {
        errors[field.key] = "تاریخ و زمان معتبر وارد کنید.";
      }
      if (field.type !== "number" && field.type !== "opacity") continue;
      if (value === undefined && field.key.startsWith("style.")) continue;

      const number = typeof value === "number" ? value : Number.NaN;
      if (!Number.isFinite(number)) {
        errors[field.key] = "مقدار عددی معتبر وارد کنید.";
      } else if (field.min !== undefined && number < field.min) {
        errors[field.key] = `مقدار باید حداقل ${field.min} باشد.`;
      } else if (field.max !== undefined && number > field.max) {
        errors[field.key] = `مقدار نباید بیشتر از ${field.max} باشد.`;
      }
    }
  }

  if (isPositionKind(props.kind)) {
    for (const key of ["accountSize", "riskPercent", "leverage", "lotSize"] as const) {
      if (!(form[key] > 0)) errors[key] ??= "مقدار باید بیشتر از صفر باشد.";
    }
    if (props.mode === "tool") {
      if (!(form.stopPercent > 0)) errors.stopPercent = "درصد حد ضرر باید بیشتر از صفر باشد.";
      if (!(form.targetPercent > 0)) errors.targetPercent = "درصد حد سود باید بیشتر از صفر باشد.";
      const belowEntry = props.kind === "long-position" ? "stopPercent" : "targetPercent";
      if (form[belowEntry] >= 100) errors[belowEntry] = "فاصلهٔ قیمت پایین‌تر از ورود باید کمتر از ۱۰۰٪ باشد.";
    } else {
      Object.assign(errors, positionPriceErrors(props.kind, form));
      const [entry, end] = form.points;
      const [initialEntry, initialEnd] = props.initialValues.points;
      if (entry?.time != null && end?.time != null && end.time <= entry.time &&
          (entry.time !== initialEntry?.time || end.time !== initialEnd?.time)) {
        errors["points.1.time"] = "زمان پایان باید بعد از زمان ورود باشد.";
      }
    }
  }

  return errors;
});

const hasErrors = computed(() => Object.keys(fieldErrors.value).length > 0);

const rewardRisk = computed(() => {
  if (!isPositionKind(props.kind)) return "";
  const { entryPrice, stopPrice, targetPrice, stopPercent, targetPercent } = form;
  const { entryPrice: entryError, stopPrice: stopError, targetPrice: targetError } = fieldErrors.value;
  if (entryError || stopError || targetError) return "";
  const ratio = props.mode === "tool" ? targetPercent / stopPercent
    : Math.abs(targetPrice - entryPrice) / Math.abs(entryPrice - stopPrice);
  return Number.isFinite(ratio) && ratio > 0
    ? ratio.toLocaleString("en-US", { maximumSignificantDigits: 4 })
    : "";
});

watch(
  () => props.initialValues,
  values => {
    Object.assign(form, structuredClone(toRaw(values)));
    activeTab.value = tabs.value[0]?.id ?? "";
  },
  { immediate: true },
);

function close(): void {
  if (!props.saving) emit("close");
}

function save(): void {
  if (!hasErrors.value && !props.saving) emit("save", structuredClone(toRaw(form)));
}
</script>

<style scoped>
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: grid;
  place-items: center;
  padding: 8px;
  background: rgba(3, 7, 14, .72);
  backdrop-filter: blur(3px);
}
.settings-backdrop--floating {
  display: block;
  padding: 0;
  background: transparent;
  backdrop-filter: none;
  pointer-events: auto;
}
.settings-dialog {
  position: relative;
  width: min(480px, calc(100vw - 16px));
  max-height: min(720px, calc(100dvh - 16px));
  overflow: hidden;
  color: #d7deeb;
  background: #171d29;
  border: 1px solid #354054;
  border-radius: 12px;
  box-shadow: 0 22px 70px rgba(0, 0, 0, .48);
  font-size: 13px;
}
.settings-dialog--floating {
  position: fixed;
  width: min(440px, calc(100vw - 16px));
  max-height: min(660px, calc(100dvh - 16px));
  margin: 0;
  pointer-events: auto;
  box-shadow: 0 14px 42px rgba(0, 0, 0, .52);
  border-color: #47546b;
}
.settings-form {
  display: flex;
  flex-direction: column;
  max-height: inherit;
}
.dialog-header {
  min-height: 66px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid #2b3444;
}
.dialog-header strong { display: block; font-size: 14px; }
.dialog-header small { display: block; margin-top: 5px; color: #8491a8; font-size: 11px; line-height: 1.6; }
.close-button {
  flex: none;
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 6px;
  color: #aab5c7;
  background: transparent;
  font-size: 22px;
  cursor: pointer;
}
.close-button:hover { background: #283244; color: #fff; }
.settings-tabs {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  padding: 8px 10px 0;
  border-bottom: 1px solid #2b3444;
}
.settings-tabs button {
  flex: 1 0 auto;
  min-width: 72px;
  min-height: 37px;
  padding: 7px 9px;
  border: 0;
  border-bottom: 2px solid transparent;
  color: #8f9db3;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
}
.settings-tabs button.active { color: #f0b90b; border-bottom-color: #f0b90b; }
.dialog-content { flex: 1 1 auto; overflow-y: auto; min-height: 0; padding: 16px; }
.settings-section { display: grid; gap: 13px; }
.field { display: grid; gap: 6px; color: #b9c4d5; }
.field-label { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.field-value { color: #e2bb44; font-variant-numeric: tabular-nums; }
.field input:not([type="checkbox"]):not([type="range"]),
.field select,
.field textarea {
  width: 100%;
  min-height: 37px;
  box-sizing: border-box;
  padding: 7px 10px;
  color: #e6edf7;
  background: #101622;
  border: 1px solid #344057;
  border-radius: 6px;
  outline: none;
  font: inherit;
  font-variant-numeric: tabular-nums;
}
.field textarea { resize: vertical; min-height: 100px; font-family: inherit; }
.field input:focus, .field select:focus, .field textarea:focus { border-color: #d9a900; }
.field input[aria-invalid="true"] { border-color: #e35b66; }
.field--boolean { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.field--boolean input { width: 16px; height: 16px; accent-color: #d9a900; }
.field .color-input { width: 44px; min-height: 32px; padding: 2px; border: 1px solid #344057; border-radius: 5px; background: #101622; }
.field .range-input { width: 100%; accent-color: #d9a900; }
.field-error { color: #ff858d; font-size: 11px; line-height: 1.6; }
.dialog-footer {
  flex: none;
  display: flex;
  justify-content: flex-start;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid #2b3444;
}
.dialog-footer button {
  min-height: 36px;
  border-radius: 6px;
  padding: 0 14px;
  cursor: pointer;
  font-size: 12px;
}
.cancel-button { color: #b8c2d2; background: #252e3d; border: 1px solid #3b4659; }
.save-button { color: #141a24; background: #f0b90b; border: 1px solid #f0b90b; font-weight: 700; }
.save-button:disabled { opacity: .45; cursor: not-allowed; }
@media (max-width: 520px) {
  .settings-backdrop { padding: 8px; }
  .settings-dialog { width: calc(100vw - 16px); }
}
</style>
