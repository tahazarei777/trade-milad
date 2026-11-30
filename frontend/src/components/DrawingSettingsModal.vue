<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="settings-backdrop"
      :class="{ 'settings-backdrop--floating': mode === 'drawing' }"
      @click.self="emit('close')"
    >
      <section
        class="settings-dialog"
        :class="{ 'settings-dialog--floating': mode === 'drawing' }"
        :style="modalStyle"
        role="dialog"
        :aria-modal="mode === 'tool' ? 'true' : 'false'"
        :aria-label="dialogTitle"
        dir="rtl"
        @click.stop
        @pointerdown.stop
      >
        <form
          class="settings-form"
          @submit.prevent="save"
          @keydown.esc.stop.prevent="emit('close')"
        >
          <header class="dialog-header">
            <div>
              <strong>{{ dialogTitle }}</strong>
              <small>
                {{ mode === "tool"
                  ? "این تنظیمات برای ترسیم‌های بعدی همین ابزار استفاده می‌شود."
                  : "تغییرات فقط روی همین شکل اعمال می‌شود." }}
              </small>
            </div>
            <button
              class="close-button"
              type="button"
              aria-label="بستن"
              @click="emit('close')"
            >
              ×
            </button>
          </header>

          <nav class="settings-tabs" aria-label="دسته‌بندی تنظیمات">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              :class="{ active: activeTab === tab.id }"
              @click="activeTab = tab.id"
            >
              {{ tab.label }}
            </button>
          </nav>

          <div class="dialog-content">
            <section
              v-for="tab in tabs"
              v-show="activeTab === tab.id"
              :key="tab.id"
              class="settings-section"
              :aria-label="tab.label"
            >
              <label
                v-for="field in tab.fields"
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
                    :min="field.min"
                    :max="field.max"
                    :step="field.step ?? 'any'"
                    :value="inputValue(field.key)"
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
            </section>
          </div>

          <footer class="dialog-footer">
            <button
              class="cancel-button"
              type="button"
              @click="emit('close')"
            >
              انصراف
            </button>
            <button
              class="save-button"
              type="submit"
              :disabled="hasErrors"
            >
              ذخیره تنظیمات
            </button>
          </footer>
        </form>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import {
  buildDrawingSettingsTabs,
  type DrawingSettingsField,
} from "../services/drawing-settings.schema";
import type { DrawingSettingsForm } from "../services/drawing-settings.service";

const props = defineProps<{
  visible: boolean;
  mode: "tool" | "drawing";
  toolId: string;
  kind: string;
  direction: "long" | "short" | null;
  initialValues: DrawingSettingsForm;
  position?: { x: number; y: number };
}>();

const emit = defineEmits<{
  (event: "close"): void;
  (event: "save", values: DrawingSettingsForm): void;
}>();

type MutableContainer = Record<string, unknown> | unknown[];

const form = reactive<DrawingSettingsForm>(structuredClone(props.initialValues));
const activeTab = ref("");
const tabs = computed(() => buildDrawingSettingsTabs(
  props.kind,
  props.mode,
  form,
));
const dialogTitle = computed(() => {
  const name = props.kind.replace(/-/g, " ");
  return props.mode === "tool"
    ? `تنظیمات پیش‌فرض ابزار ${name}`
    : `تنظیمات شکل ${name}`;
});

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
      if (field.type !== "number" && field.type !== "opacity") continue;

      const value = getFieldValue(field.key);
      const number = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(number)) {
        errors[field.key] = "یک مقدار عددی معتبر وارد کن.";
      } else if (field.min !== undefined && number < field.min) {
        errors[field.key] = `مقدار باید حداقل ${field.min} باشد.`;
      } else if (field.max !== undefined && number > field.max) {
        errors[field.key] = `مقدار نباید بیشتر از ${field.max} باشد.`;
      }
    }
  }

  const isPosition = props.kind === "long-position" || props.kind === "short-position";
  if (isPosition) {
    if (props.mode === "tool") {
      if (!(form.stopPercent > 0)) errors.stopPercent = "درصد حد ضرر باید بیشتر از صفر باشد.";
      if (!(form.targetPercent > 0)) errors.targetPercent = "درصد حد سود باید بیشتر از صفر باشد.";
    } else {
      const pricesValid = [form.entryPrice, form.stopPrice, form.targetPrice]
        .every(value => Number.isFinite(value) && value > 0);
      if (!pricesValid) {
        errors.entryPrice ??= "قیمت ورود باید بیشتر از صفر باشد.";
        errors.stopPrice ??= "قیمت حد ضرر باید بیشتر از صفر باشد.";
        errors.targetPrice ??= "قیمت حد سود باید بیشتر از صفر باشد.";
      } else {
        const validDirection = props.direction === "long"
          ? form.stopPrice < form.entryPrice && form.targetPrice > form.entryPrice
          : form.targetPrice < form.entryPrice && form.stopPrice > form.entryPrice;

        if (!validDirection) {
          errors.stopPrice = props.direction === "long"
            ? "حد ضرر باید پایین‌تر از قیمت ورود باشد."
            : "حد ضرر باید بالاتر از قیمت ورود باشد.";
          errors.targetPrice = props.direction === "long"
            ? "حد سود باید بالاتر از قیمت ورود باشد."
            : "حد سود باید پایین‌تر از قیمت ورود باشد.";
        }
      }
    }
  }

  return errors;
});

const hasErrors = computed(() => Object.keys(fieldErrors.value).length > 0);

const modalStyle = computed(() => {
  if (typeof window === "undefined") return {};

  const width = Math.min(460, window.innerWidth - 16);
  const height = Math.min(660, window.innerHeight - 16);

  if (props.mode === "tool") return {};

  const hint = props.position ?? {
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
  };
  const gap = 18;
  let left = hint.x + gap;
  if (left + width > window.innerWidth - 8) {
    left = hint.x - width - gap;
  }
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));

  let top = hint.y - 90;
  top = Math.max(8, Math.min(top, window.innerHeight - height - 8));

  return { left: `${left}px`, top: `${top}px` };
});

watch(
  () => [props.visible, props.kind, props.mode, props.initialValues] as const,
  ([visible, , , values]) => {
    if (!visible) return;

    const cloned = structuredClone(values);
    // Highlighter's factory width is 20px; this settings dialog follows the
    // requested 1–10px drawing-width limit.
    if (cloned.style.width > 10) cloned.style.width = 10;

    Object.assign(form, cloned);
    form.style = cloned.style;
    activeTab.value = tabs.value[0]?.id ?? "";
  },
  { deep: true, immediate: true },
);

function save(): void {
  if (hasErrors.value) return;

  emit("save", {
    ...structuredClone(form),
    style: structuredClone(form.style),
  });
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
