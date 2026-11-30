<template>
  <div v-if="visible" class="settings-backdrop" @click.self="emit('close')">
    <section
      class="settings-dialog"
      role="dialog"
      aria-modal="true"
      :aria-label="dialogTitle"
      dir="rtl"
      @click.stop
      @pointerdown.stop
    >
      <header class="dialog-header">
        <div>
          <strong>{{ dialogTitle }}</strong>
          <small>{{ mode === "tool" ? "برای موقعیت‌های جدید این ابزار اعمال می‌شود" : "فقط روی همین موقعیت معاملاتی اعمال می‌شود" }}</small>
        </div>
        <button class="close-button" type="button" aria-label="بستن" @click="emit('close')">×</button>
      </header>

      <nav class="settings-tabs" aria-label="دسته‌بندی تنظیمات">
        <button type="button" :class="{ active: activeTab === 'levels' }" @click="activeTab = 'levels'">
          {{ mode === "tool" ? "پیش‌فرض‌ها" : "قیمت‌ها" }}
        </button>
        <button type="button" :class="{ active: activeTab === 'risk' }" @click="activeTab = 'risk'">
          ریسک و محاسبات
        </button>
        <button type="button" :class="{ active: activeTab === 'appearance' }" @click="activeTab = 'appearance'">
          نمایش
        </button>
      </nav>

      <div class="dialog-content">
        <div v-if="activeTab === 'levels'" class="settings-section">
          <template v-if="mode === 'tool'">
            <p class="section-hint">این درصدها هنگام رسم موقعیت جدید، نسبت به قیمت ورود محاسبه می‌شوند.</p>
            <label class="field">
              <span>فاصله حد ضرر از ورود (%)</span>
              <input v-model.number="form.stopPercent" type="number" min="0.000001" step="0.1" />
            </label>
            <label class="field">
              <span>فاصله حد سود از ورود (%)</span>
              <input v-model.number="form.targetPercent" type="number" min="0.000001" step="0.1" />
            </label>
          </template>
          <template v-else>
            <p class="section-hint">قیمت‌ها را وارد کن؛ خطوط و ناحیه‌های موقعیت بر اساس آن‌ها جابه‌جا می‌شوند.</p>
            <label class="field">
              <span>قیمت ورود</span>
              <input v-model.number="form.entryPrice" type="number" min="0" step="any" />
            </label>
            <label class="field">
              <span>حد سود (TP)</span>
              <input v-model.number="form.targetPrice" type="number" min="0" step="any" />
            </label>
            <label class="field">
              <span>حد ضرر (SL)</span>
              <input v-model.number="form.stopPrice" type="number" min="0" step="any" />
            </label>
            <p class="direction-hint">
              {{ direction === "long" ? "موقعیت خرید: حد سود باید بالاتر و حد ضرر پایین‌تر از ورود باشد." : "موقعیت فروش: حد سود باید پایین‌تر و حد ضرر بالاتر از ورود باشد." }}
            </p>
          </template>
        </div>

        <div v-else-if="activeTab === 'risk'" class="settings-section">
          <p class="section-hint">این مقادیر فقط برای محاسبه آمار و نسبت ریسک به بازده روی چارت هستند و سفارشی در صرافی ثبت نمی‌کنند.</p>
          <label class="field">
            <span>سرمایه حساب</span>
            <input v-model.number="form.accountSize" type="number" min="0.000001" step="any" />
          </label>
          <label class="field">
            <span>ریسک حساب (%)</span>
            <input v-model.number="form.riskPercent" type="number" min="0.000001" max="100" step="0.1" />
          </label>
          <label class="field">
            <span>اهرم محاسباتی</span>
            <input v-model.number="form.leverage" type="number" min="0.000001" step="any" />
          </label>
          <label class="field">
            <span>اندازه هر واحد (Lot size)</span>
            <input v-model.number="form.lotSize" type="number" min="0.000001" step="any" />
          </label>
        </div>

        <div v-else class="settings-section">
          <div class="color-row">
            <label class="color-field">
              <span>رنگ حد سود</span>
              <input v-model="form.targetColor" type="color" />
            </label>
            <label class="color-field">
              <span>رنگ حد ضرر</span>
              <input v-model="form.stopColor" type="color" />
            </label>
          </div>
          <label class="field">
            <span>شفافیت ناحیه حد سود ({{ form.targetTransparency }}٪)</span>
            <input v-model.number="form.targetTransparency" type="range" min="0" max="100" step="1" />
          </label>
          <label class="field">
            <span>شفافیت ناحیه حد ضرر ({{ form.stopTransparency }}٪)</span>
            <input v-model.number="form.stopTransparency" type="range" min="0" max="100" step="1" />
          </label>
          <label class="check-field">
            <input v-model="form.showStats" type="checkbox" />
            <span>نمایش دائمی آمار موقعیت</span>
          </label>
          <label class="check-field">
            <input v-model="form.compactStats" type="checkbox" />
            <span>نمایش فشرده آمار</span>
          </label>
        </div>

        <p v-if="errorMessage" class="form-error" role="alert">{{ errorMessage }}</p>
      </div>

      <footer class="dialog-footer">
        <button class="cancel-button" type="button" @click="emit('close')">انصراف</button>
        <button class="save-button" type="button" @click="save">ذخیره تنظیمات</button>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import type { PositionSettingsForm } from "../services/drawing-settings.service";

const props = defineProps<{
  visible: boolean;
  mode: "tool" | "drawing";
  toolId: "long_position" | "short_position";
  direction: "long" | "short";
  initialValues: PositionSettingsForm;
}>();

const emit = defineEmits<{
  (event: "close"): void;
  (event: "save", values: PositionSettingsForm): void;
}>();

const activeTab = ref<"levels" | "risk" | "appearance">("levels");
const errorMessage = ref("");

const form = reactive<PositionSettingsForm>({
  ...props.initialValues,
});

const dialogTitle = computed(() => {
  const toolName = props.direction === "long" ? "موقعیت خرید (Long)" : "موقعیت فروش (Short)";
  return props.mode === "tool" ? "تنظیمات ابزار " + toolName : "تنظیمات " + toolName;
});

watch(
  () => [props.visible, props.initialValues] as const,
  ([visible, values]) => {
    if (!visible) return;
    Object.assign(form, values);
    activeTab.value = "levels";
    errorMessage.value = "";
  },
  { deep: true, immediate: true },
);

function isPositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function save(): void {
  errorMessage.value = "";

  const commonPositive = [
    form.accountSize,
    form.riskPercent,
    form.leverage,
    form.lotSize,
  ].every(isPositive);

  if (!commonPositive || form.riskPercent > 100) {
    errorMessage.value = "مقادیر سرمایه، ریسک، اهرم و اندازه واحد را بررسی کن.";
    activeTab.value = "risk";
    return;
  }

  if (
    !Number.isFinite(form.stopTransparency) ||
    !Number.isFinite(form.targetTransparency) ||
    form.stopTransparency < 0 ||
    form.stopTransparency > 100 ||
    form.targetTransparency < 0 ||
    form.targetTransparency > 100
  ) {
    errorMessage.value = "شفافیت باید بین ۰ تا ۱۰۰ باشد.";
    activeTab.value = "appearance";
    return;
  }

  if (props.mode === "tool") {
    if (!isPositive(form.stopPercent) || !isPositive(form.targetPercent)) {
      errorMessage.value = "درصد پیش‌فرض حد سود و حد ضرر باید بیشتر از صفر باشد.";
      activeTab.value = "levels";
      return;
    }
  } else {
    if (![form.entryPrice, form.stopPrice, form.targetPrice].every(isPositive)) {
      errorMessage.value = "قیمت ورود، حد سود و حد ضرر باید عددی بزرگ‌تر از صفر باشند.";
      activeTab.value = "levels";
      return;
    }

    const valid =
      props.direction === "long"
        ? form.stopPrice < form.entryPrice && form.targetPrice > form.entryPrice
        : form.targetPrice < form.entryPrice && form.stopPrice > form.entryPrice;

    if (!valid) {
      errorMessage.value = props.direction === "long"
        ? "برای موقعیت خرید، حد ضرر باید پایین‌تر و حد سود بالاتر از قیمت ورود باشد."
        : "برای موقعیت فروش، حد سود باید پایین‌تر و حد ضرر بالاتر از قیمت ورود باشد.";
      activeTab.value = "levels";
      return;
    }
  }

  emit("save", { ...form });
}
</script>

<style scoped>
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: 18px;
  background: rgba(3, 7, 14, .72);
  backdrop-filter: blur(3px);
}
.settings-dialog {
  width: min(460px, calc(100vw - 28px));
  max-height: min(680px, calc(100dvh - 36px));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #d7deeb;
  background: #171d29;
  border: 1px solid #354054;
  border-radius: 12px;
  box-shadow: 0 22px 70px rgba(0, 0, 0, .48);
  font-size: 13px;
}
.dialog-header {
  min-height: 66px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid #2b3444;
}
.dialog-header strong { display: block; font-size: 14px; }
.dialog-header small { display: block; margin-top: 5px; color: #8491a8; font-size: 11px; }
.close-button {
  width: 30px; height: 30px; border: 0; border-radius: 6px;
  color: #aab5c7; background: transparent; font-size: 22px; cursor: pointer;
}
.close-button:hover { background: #283244; color: #fff; }
.settings-tabs { display: flex; gap: 4px; padding: 8px 10px 0; border-bottom: 1px solid #2b3444; }
.settings-tabs button {
  flex: 1; min-height: 37px; padding: 7px 5px; border: 0; border-bottom: 2px solid transparent;
  color: #8f9db3; background: transparent; cursor: pointer; font-size: 12px;
}
.settings-tabs button.active { color: #f0b90b; border-bottom-color: #f0b90b; }
.dialog-content { overflow-y: auto; padding: 16px; }
.settings-section { display: grid; gap: 13px; }
.section-hint, .direction-hint { margin: 0; color: #91a0b7; font-size: 11px; line-height: 1.8; }
.field { display: grid; gap: 6px; color: #b9c4d5; }
.field input:not([type="range"]) {
  width: 100%; height: 37px; box-sizing: border-box; padding: 7px 10px;
  color: #e6edf7; background: #101622; border: 1px solid #344057; border-radius: 6px;
  outline: none; font-size: 13px; font-variant-numeric: tabular-nums;
}
.field input:focus { border-color: #d9a900; }
.field input[type="range"] { width: 100%; accent-color: #d9a900; }
.color-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.color-field { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #b9c4d5; }
.color-field input { width: 42px; height: 32px; border: 1px solid #344057; border-radius: 5px; background: #101622; padding: 2px; }
.check-field { display: flex; align-items: center; gap: 9px; color: #b9c4d5; }
.check-field input { accent-color: #d9a900; }
.form-error { margin: 12px 0 0; color: #ff858d; font-size: 11px; line-height: 1.7; }
.dialog-footer { display: flex; justify-content: flex-start; gap: 8px; padding: 12px 16px; border-top: 1px solid #2b3444; }
.dialog-footer button { min-height: 36px; border-radius: 6px; padding: 0 14px; cursor: pointer; font-size: 12px; }
.cancel-button { color: #b8c2d2; background: #252e3d; border: 1px solid #3b4659; }
.save-button { color: #141a24; background: #f0b90b; border: 1px solid #f0b90b; font-weight: 700; }
@media (max-width: 520px) {
  .settings-backdrop { padding: 8px; }
  .settings-dialog { width: calc(100vw - 16px); }
  .settings-tabs button { font-size: 10px; }
}
</style>
