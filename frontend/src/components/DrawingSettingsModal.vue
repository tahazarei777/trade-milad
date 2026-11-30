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
      :style="mode === 'drawing' ? floatingDialogStyle : undefined"
      role="dialog"
      :aria-modal="mode === 'tool' ? 'true' : 'false'"
      :aria-label="dialogTitle"
      dir="rtl"
      @click.stop
      @pointerdown.stop
    >
      <header class="dialog-header">
        <div>
          <strong>{{ dialogTitle }}</strong>
          <small>{{ mode === "tool" ? "برای ترسیم‌های بعدی این ابزار ذخیره می‌شود" : "فقط روی همین شکل انتخاب‌شده اعمال می‌شود" }}</small>
        </div>
        <button class="close-button" type="button" aria-label="بستن" @click="emit('close')">×</button>
      </header>

      <nav class="settings-tabs" aria-label="دسته‌بندی تنظیمات">
        <button type="button" :class="{ active: activeTab === 'appearance' }" @click="activeTab = 'appearance'">ظاهر</button>
        <button type="button" :class="{ active: activeTab === 'display' }" @click="activeTab = 'display'">نمایش و رفتار</button>
        <button type="button" :class="{ active: activeTab === 'content' }" @click="activeTab = 'content'">
          {{ isPosition ? "قیمت و ریسک" : "متن و اطلاعات" }}
        </button>
      </nav>

      <div class="dialog-content">
        <div v-if="activeTab === 'appearance'" class="settings-section">
          <div class="color-row">
            <label class="color-field">
              <span>رنگ اصلی</span>
              <input v-model="form.style.color" type="color" />
            </label>
            <label class="color-field">
              <span>رنگ متن</span>
              <input v-model="form.style.textColor" type="color" />
            </label>
          </div>

          <label class="field">
            <span>ضخامت خط ({{ form.style.width }} px)</span>
            <input v-model.number="form.style.width" type="range" min="1" max="8" step="1" />
          </label>

          <label class="field">
            <span>نوع خط</span>
            <select v-model="form.style.lineStyle">
              <option value="solid">پیوسته</option>
              <option value="dashed">خط‌چین</option>
              <option value="dotted">نقطه‌چین</option>
            </select>
          </label>

          <div v-if="isPosition" class="position-colors">
            <div class="color-row">
              <label class="color-field"><span>رنگ حد سود</span><input v-model="form.style.targetColor" type="color" /></label>
              <label class="color-field"><span>رنگ حد ضرر</span><input v-model="form.style.stopColor" type="color" /></label>
            </div>
            <label class="field"><span>شفافیت حد سود ({{ form.style.targetTransparency }}٪)</span><input v-model.number="form.style.targetTransparency" type="range" min="0" max="100" step="1" /></label>
            <label class="field"><span>شفافیت حد ضرر ({{ form.style.stopTransparency }}٪)</span><input v-model.number="form.style.stopTransparency" type="range" min="0" max="100" step="1" /></label>
          </div>

          <div class="check-card">
            <label class="check-field">
              <input v-model="form.style.fillBackground" type="checkbox" />
              <span>فعال‌سازی رنگ پس‌زمینه / ناحیه داخلی</span>
            </label>
            <label class="color-field">
              <span>رنگ پس‌زمینه</span>
              <input v-model="form.style.backgroundColor" type="color" />
            </label>
            <label class="field">
              <span>شفافیت پس‌زمینه ({{ form.style.transparency }}٪)</span>
              <input v-model.number="form.style.transparency" type="range" min="0" max="100" step="1" />
            </label>
          </div>

          <label class="field">
            <span>اندازه متن ({{ form.style.fontSize }} px)</span>
            <input v-model.number="form.style.fontSize" type="range" min="8" max="36" step="1" />
          </label>
        </div>

        <div v-else-if="activeTab === 'display'" class="settings-section">
          <p class="section-hint">گزینه‌هایی که برای نوع این ابزار کاربرد نداشته باشند، توسط موتور رسم نادیده گرفته می‌شوند.</p>
          <label class="check-field"><input v-model="form.style.showPriceLabels" type="checkbox" /><span>نمایش برچسب قیمت</span></label>
          <label class="check-field"><input v-model="form.style.showTime" type="checkbox" /><span>نمایش زمان</span></label>
          <label class="check-field"><input v-model="form.style.showStats" type="checkbox" /><span>نمایش آمار</span></label>
          <label class="check-field"><input v-model="form.style.extendLeft" type="checkbox" /><span>امتداد به سمت چپ</span></label>
          <label class="check-field"><input v-model="form.style.extendRight" type="checkbox" /><span>امتداد به سمت راست</span></label>
          <label class="check-field"><input v-model="form.style.showMiddlePoint" type="checkbox" /><span>نمایش نقطه میانی</span></label>
          <label class="check-field"><input v-model="form.style.bold" type="checkbox" /><span>متن ضخیم</span></label>
          <label class="check-field"><input v-model="form.style.italic" type="checkbox" /><span>متن مورب</span></label>
          <label class="check-field"><input v-model="form.style.drawBorder" type="checkbox" /><span>نمایش حاشیه متن</span></label>
          <label class="check-field"><input v-model="form.style.wordWrap" type="checkbox" /><span>شکستن خودکار متن</span></label>
          <label class="check-field"><input v-model="form.style.showText" type="checkbox" /><span>نمایش متن و برچسب‌های سطوح</span></label>
          <label class="check-field"><input v-model="form.style.showPrices" type="checkbox" /><span>نمایش قیمت سطوح</span></label>
          <label class="check-field"><input v-model="form.style.showCoeffs" type="checkbox" /><span>نمایش ضرایب سطوح</span></label>
          <label class="check-field"><input v-model="form.style.reverse" type="checkbox" /><span>معکوس کردن ترتیب سطوح</span></label>
          <label class="check-field"><input v-model="form.style.fibLevelsAsPercents" type="checkbox" /><span>نمایش درصدی سطوح فیبوناچی</span></label>
          <label class="check-field"><input v-model="form.style.fibLevelsBasedOnLogScale" type="checkbox" /><span>محاسبه سطوح بر مبنای مقیاس لگاریتمی</span></label>
          <label class="check-field"><input v-model="form.style.extendTop" type="checkbox" /><span>امتداد به بالای محدوده</span></label>
          <label class="check-field"><input v-model="form.style.extendBottom" type="checkbox" /><span>امتداد به پایین محدوده</span></label>
          <label class="check-field"><input v-model="form.style.showVolume" type="checkbox" /><span>نمایش حجم</span></label>
          <label class="check-field"><input v-model="form.style.showWave" type="checkbox" /><span>نمایش خطوط موج</span></label>
          <div v-if="Array.isArray(form.style.levels)" class="levels-editor">
            <strong>تنظیم سطوح و ضرایب</strong>
            <div v-for="(level, index) in form.style.levels" :key="index" class="level-row">
              <label class="level-visible"><input v-model="level.visible" type="checkbox" /><span>{{ Number(level.coeff).toFixed(3) }}</span></label>
              <input v-model.number="level.coeff" class="level-coeff" type="number" step="0.001" aria-label="ضریب سطح" />
              <input v-model="level.color" class="level-color" type="color" aria-label="رنگ سطح" />
            </div>
          </div>
        </div>

        <div v-else class="settings-section">
          <template v-if="isPosition">
            <p class="section-hint" v-if="mode === 'tool'">
              فاصله حد سود و حد ضرر برای موقعیت‌های جدید، به‌صورت درصدی از قیمت ورود محاسبه می‌شود.
            </p>
            <template v-if="mode === 'tool'">
              <label class="field"><span>فاصله حد سود از ورود (%)</span><input v-model.number="form.targetPercent" type="number" min="0.000001" step="0.1" /></label>
              <label class="field"><span>فاصله حد ضرر از ورود (%)</span><input v-model.number="form.stopPercent" type="number" min="0.000001" step="0.1" /></label>
            </template>
            <template v-else>
              <p class="section-hint">این قیمت‌ها فقط روی همین موقعیت اعمال می‌شوند و خطوط حد سود و حد ضرر را جابه‌جا می‌کنند.</p>
              <label class="field"><span>قیمت ورود</span><input v-model.number="form.entryPrice" type="number" min="0" step="any" /></label>
              <label class="field"><span>حد سود (TP)</span><input v-model.number="form.targetPrice" type="number" min="0" step="any" /></label>
              <label class="field"><span>حد ضرر (SL)</span><input v-model.number="form.stopPrice" type="number" min="0" step="any" /></label>
              <p class="direction-hint">
                {{ direction === "long" ? "Long: حد سود بالاتر و حد ضرر پایین‌تر از ورود باشد." : "Short: حد سود پایین‌تر و حد ضرر بالاتر از ورود باشد." }}
              </p>
            </template>
            <div class="risk-fields">
              <strong>محاسبات ریسک</strong>
              <label class="field"><span>سرمایه حساب</span><input v-model.number="form.accountSize" type="number" min="0.000001" step="any" /></label>
              <label class="field"><span>ریسک حساب (%)</span><input v-model.number="form.riskPercent" type="number" min="0.000001" max="100" step="0.1" /></label>
              <label class="field"><span>اهرم محاسباتی</span><input v-model.number="form.leverage" type="number" min="0.000001" step="any" /></label>
              <label class="field"><span>اندازه هر واحد (Lot size)</span><input v-model.number="form.lotSize" type="number" min="0.000001" step="any" /></label>
            </div>
          </template>
          <template v-else>
            <p class="section-hint">محتوا و نام فقط برای همین شکل ذخیره می‌شود. در تنظیمات پیش‌فرض ابزار، متن پیش‌فرض روی رسم‌های بعدی اعمال می‌شود.</p>
            <label class="field"><span>نام شکل</span><input v-model="form.name" type="text" maxlength="80" placeholder="نام دلخواه" /></label>
            <label class="field"><span>متن داخل شکل</span><textarea v-model="form.text" rows="4" maxlength="2000" placeholder="متن یا توضیح..." /></label>
          </template>
        </div>

        <p v-if="errorMessage" class="form-error" role="alert">{{ errorMessage }}</p>
      </div>

      <footer class="dialog-footer">
        <button class="cancel-button" type="button" @click="emit('close')">انصراف</button>
        <button class="save-button" type="button" @click="save">ذخیره تنظیمات</button>
      </footer>
    </section>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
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

const activeTab = ref<"appearance" | "display" | "content">("appearance");
const errorMessage = ref("");
const form = reactive<DrawingSettingsForm>(structuredClone(props.initialValues));
const isPosition = computed(() => props.kind === "long-position" || props.kind === "short-position");
const dialogTitle = computed(() => {
  const name = props.kind.replace(/-/g, " ");
  return props.mode === "tool" ? `تنظیمات پیش‌فرض ابزار ${name}` : `تنظیمات شکل ${name}`;
});
const floatingDialogStyle = computed(() => {
  if (props.mode !== "drawing" || !props.position || typeof window === "undefined") return {};

  const width = Math.min(440, window.innerWidth - 16);
  const height = Math.min(660, window.innerHeight - 16);
  const gap = 18;

  let left = props.position.x + gap;
  if (left + width > window.innerWidth - 8) {
    left = props.position.x - width - gap;
  }
  left = Math.max(8, Math.min(left, window.innerWidth - width - 8));

  let top = props.position.y - 90;
  top = Math.max(8, Math.min(top, window.innerHeight - height - 8));

  return {
    left: `${left}px`,
    top: `${top}px`,
  };
});

watch(
  () => [props.visible, props.initialValues] as const,
  ([visible, values]) => {
    if (!visible) return;
    Object.assign(form, structuredClone(values));
    form.style = { ...values.style };
    activeTab.value = "appearance";
    errorMessage.value = "";
  },
  { deep: true, immediate: true },
);

function positive(value: unknown): boolean {
  const number = Number(value);
  return Number.isFinite(number) && number > 0;
}

function save(): void {
  errorMessage.value = "";
  const style = form.style ?? {};
  if (!positive(style.width) || !positive(style.fontSize)) {
    errorMessage.value = "ضخامت خط و اندازه متن باید بیشتر از صفر باشند.";
    activeTab.value = "appearance";
    return;
  }
  if (!Number.isFinite(Number(style.transparency)) || Number(style.transparency) < 0 || Number(style.transparency) > 100) {
    errorMessage.value = "شفافیت باید بین ۰ تا ۱۰۰ باشد.";
    activeTab.value = "appearance";
    return;
  }

  if (isPosition.value) {
    if (![form.accountSize, form.riskPercent, form.leverage, form.lotSize].every(positive) || form.riskPercent > 100) {
      errorMessage.value = "مقادیر سرمایه، ریسک، اهرم و اندازه واحد را بررسی کن.";
      activeTab.value = "content";
      return;
    }
    if (props.mode === "tool") {
      if (!positive(form.stopPercent) || !positive(form.targetPercent)) {
        errorMessage.value = "درصد پیش‌فرض حد سود و حد ضرر باید بیشتر از صفر باشند.";
        activeTab.value = "content";
        return;
      }
    } else {
      if (![form.entryPrice, form.stopPrice, form.targetPrice].every(positive)) {
        errorMessage.value = "قیمت ورود، حد سود و حد ضرر باید بزرگ‌تر از صفر باشند.";
        activeTab.value = "content";
        return;
      }
      const valid = props.direction === "long"
        ? form.stopPrice < form.entryPrice && form.targetPrice > form.entryPrice
        : form.targetPrice < form.entryPrice && form.stopPrice > form.entryPrice;
      if (!valid) {
        errorMessage.value = props.direction === "long"
          ? "برای Long، حد ضرر باید پایین‌تر و حد سود بالاتر از ورود باشد."
          : "برای Short، حد سود باید پایین‌تر و حد ضرر بالاتر از ورود باشد.";
        activeTab.value = "content";
        return;
      }
    }
  }

  emit("save", {
    ...form,
    style: { ...form.style },
  });
}
</script>

<style scoped>
.settings-backdrop{position:fixed;inset:0;z-index:1200;display:grid;place-items:center;padding:18px;background:rgba(3,7,14,.72);backdrop-filter:blur(3px)}
.settings-dialog{width:min(480px,calc(100vw - 28px));max-height:min(720px,calc(100dvh - 36px));display:flex;flex-direction:column;overflow:hidden;color:#d7deeb;background:#171d29;border:1px solid #354054;border-radius:12px;box-shadow:0 22px 70px rgba(0,0,0,.48);font-size:13px}
.settings-backdrop--floating{display:block;padding:0;background:transparent;backdrop-filter:none;pointer-events:none}
.settings-dialog--floating{position:fixed;width:min(440px,calc(100vw - 16px));max-height:min(660px,calc(100dvh - 16px));margin:0;pointer-events:auto;box-shadow:0 14px 42px rgba(0,0,0,.52);border-color:#47546b}
.settings-dialog--floating::before{content:"";position:absolute;top:-6px;right:26px;width:10px;height:10px;transform:rotate(45deg);background:#171d29;border-top:1px solid #47546b;border-left:1px solid #47546b}
.dialog-header{min-height:66px;display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #2b3444}
.dialog-header strong{display:block;font-size:14px}.dialog-header small{display:block;margin-top:5px;color:#8491a8;font-size:11px}
.close-button{width:30px;height:30px;border:0;border-radius:6px;color:#aab5c7;background:transparent;font-size:22px;cursor:pointer}
.close-button:hover{background:#283244;color:#fff}
.settings-tabs{display:flex;gap:4px;padding:8px 10px 0;border-bottom:1px solid #2b3444}
.settings-tabs button{flex:1;min-height:37px;padding:7px 5px;border:0;border-bottom:2px solid transparent;color:#8f9db3;background:transparent;cursor:pointer;font-size:12px}
.settings-tabs button.active{color:#f0b90b;border-bottom-color:#f0b90b}
.dialog-content{overflow-y:auto;padding:16px}.settings-section{display:grid;gap:13px}
.section-hint,.direction-hint{margin:0;color:#91a0b7;font-size:11px;line-height:1.8}
.field{display:grid;gap:6px;color:#b9c4d5}
.field input:not([type=range]),.field select,.field textarea{width:100%;min-height:37px;box-sizing:border-box;padding:7px 10px;color:#e6edf7;background:#101622;border:1px solid #344057;border-radius:6px;outline:none;font-size:13px;font-variant-numeric:tabular-nums}
.field textarea{resize:vertical;min-height:90px;font-family:inherit}.field input:focus,.field select:focus,.field textarea:focus{border-color:#d9a900}
.field input[type=range]{width:100%;accent-color:#d9a900}
.color-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.color-field{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#b9c4d5}
.color-field input{width:42px;height:32px;border:1px solid #344057;border-radius:5px;background:#101622;padding:2px}
.check-card,.risk-fields{display:grid;gap:12px;padding:12px;border:1px solid #303a4b;border-radius:8px;background:#121925}
.position-colors{display:grid;gap:10px;padding:11px;border:1px solid #303a4b;border-radius:8px;background:#121925}
.levels-editor{display:grid;gap:8px;padding:11px;border:1px solid #303a4b;border-radius:8px;background:#121925}
.levels-editor>strong{font-size:12px;color:#e2bb44}
.level-row{display:grid;grid-template-columns:1fr 72px 38px;align-items:center;gap:8px}
.level-visible{display:flex;align-items:center;gap:7px;color:#b9c4d5;font-variant-numeric:tabular-nums}
.level-visible input{accent-color:#d9a900}
.level-coeff{min-width:0;width:100%;height:28px;box-sizing:border-box;padding:4px 6px;color:#e6edf7;background:#101622;border:1px solid #344057;border-radius:5px}
.level-color{width:36px;height:28px;padding:2px;background:#101622;border:1px solid #344057;border-radius:5px}
.risk-fields>strong{font-size:12px;color:#e2bb44}.check-field{display:flex;align-items:center;gap:9px;color:#b9c4d5}.check-field input{accent-color:#d9a900}
.form-error{margin:12px 0 0;color:#ff858d;font-size:11px;line-height:1.7}
.dialog-footer{display:flex;justify-content:flex-start;gap:8px;padding:12px 16px;border-top:1px solid #2b3444}
.dialog-footer button{min-height:36px;border-radius:6px;padding:0 14px;cursor:pointer;font-size:12px}
.cancel-button{color:#b8c2d2;background:#252e3d;border:1px solid #3b4659}.save-button{color:#141a24;background:#f0b90b;border:1px solid #f0b90b;font-weight:700}
@media(max-width:520px){.settings-backdrop{padding:8px}.settings-dialog{width:calc(100vw - 16px)}.settings-tabs button{font-size:10px}}
</style>
