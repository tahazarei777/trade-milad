<template>
  <div class="journal-page" dir="rtl">
    <header class="journal-header">
      <div class="journal-brand">
        <button class="back-button" type="button" @click="closeJournal">← بازگشت به نمودار</button>
        <div>
          <h1>ژورنال معاملاتی</h1>
          <p>ثبت، بررسی و ارزیابی عملکرد معاملات</p>
        </div>
      </div>
      <div class="header-actions">
        <button class="journal-button secondary" type="button" :disabled="syncing || saving" @click="syncNow">همگام‌سازی</button>
        <label class="journal-button secondary">
          انتخاب فایل Excel
          <input type="file" accept=".xlsx,.xls" hidden @change="selectExcel">
        </label>
        <button class="journal-button primary" type="button" @click="openCreate">+ ثبت معامله</button>
      </div>
    </header>

    <main class="journal-content">
      <section class="journal-stats">
        <article class="stat-card"><span>معاملات بسته‌شده</span><strong>{{ stats.closed }}</strong><small>تعداد معاملات تکمیل‌شده</small></article>
        <article class="stat-card"><span>Win Rate</span><strong>{{ stats.winRate.toFixed(1) }}%</strong><small>درصد معاملات سودده</small></article>
        <article class="stat-card"><span>سود / زیان خالص</span><strong :class="stats.netPnl >= 0 ? 'positive' : 'negative'">{{ money(stats.netPnl) }}</strong><small>دلار</small></article>
        <article class="stat-card"><span>میانگین سود</span><strong class="positive">{{ money(stats.averageWin) }}</strong><small>برای معاملات سودده</small></article>
        <article class="stat-card"><span>میانگین زیان</span><strong class="negative">{{ money(stats.averageLoss) }}</strong><small>برای معاملات زیان‌ده</small></article>
        <article class="stat-card"><span>بیشترین افت سرمایه</span><strong class="negative">{{ money(stats.maxDrawdown) }}</strong><small>Drawdown</small></article>
      </section>

      <section class="journal-panel">
        <div class="panel-heading journal-table-heading">
          <div>
            <h2 id="journal-history" tabindex="-1">تاریخچه معاملات</h2>
            <p>معاملاتت را سریع مرور و عملکرد هرکدام را بررسی کن.</p>
          </div>
          <div class="journal-table-tools">
            <label class="journal-search">
              <Search :size="16" aria-hidden="true" />
              <InputText
                v-model="filters.global.value"
                placeholder="جست‌وجوی نماد یا توضیحات..."
                aria-label="جست‌وجو در معاملات"
              />
            </label>

            <MultiSelect
              v-model="visibleColumns"
              :options="[...allColumnOptions]"
              optionLabel="label"
              optionValue="value"
              placeholder="ستون‌ها"
              display="chip"
              class="column-picker"
            />

            <Button
              v-if="selectedTrades.length"
              type="button"
              severity="danger"
              outlined
              @click="deleteSelectedTrades"
            >
              <Trash2 :size="15" class="ml-1" />
              حذف ({{ selectedTrades.length }})
            </Button>

            <button class="journal-button secondary export-button" type="button" @click="exportCsv()">
              <Download :size="15" />
              خروجی CSV
            </button>
            <span class="trade-count">{{ journalNumber.format(orderedTrades.length) }} معامله</span>
          </div>
        </div>

        <DataTable
          v-model:selection="selectedTrades"
          v-model:expandedRows="expandedRows"
          v-model:filters="filters"
          :value="orderedTrades"
          dataKey="id"
          :loading="loading"
          :rows="10"
          paginator
          :rowsPerPageOptions="[10, 20, 50]"
          :globalFilterFields="['symbol', 'setup', 'mistake', 'marketCondition', 'position', 'timeframe']"
          :rowHover="true"
          stripedRows
          removableSort
          scrollable
          currentPageReportTemplate="{first} تا {last} از {totalRecords} معامله"
          paginatorTemplate="PrevPageLink PageLinks NextPageLink RowsPerPageDropdown CurrentPageReport"
          tableStyle="min-width: 64rem"
          class="journal-data-table"
        >
          <template #empty>
            <div class="empty-state">
              <strong v-if="loadError">دریافت معاملات ناموفق بود.</strong>
              <template v-else-if="loading">در حال دریافت معاملات...</template>
              <template v-else>معامله‌ای با این مشخصات پیدا نشد.</template>
              <button v-if="loadError" type="button" class="journal-button secondary" @click="fetchTrades">تلاش دوباره</button>
            </div>
          </template>

          <template #loading>
            <div class="table-loading">در حال بارگذاری معاملات...</div>
          </template>

          <!-- انتخاب چندگانه -->
          <Column selectionMode="multiple" headerStyle="width: 3rem" :exportable="false" />

          <!-- دکمه باز/بستن جزئیات -->
          <Column header="" style="width: 3rem">
            <template #body="{ data }">
              <button
                type="button"
                class="icon-action expand-action"
                :aria-label="expandedRows[String(data.id)] ? 'بستن جزئیات' : 'نمایش جزئیات'"
                :aria-expanded="Boolean(expandedRows[String(data.id)])"
                @click="toggleExpanded(data.id)"
              >
                <ChevronDown v-if="expandedRows[String(data.id)]" :size="16" />
                <ChevronLeft v-else :size="16" />
              </button>
            </template>
          </Column>

          <Column field="entryAt" header="تاریخ" sortable style="min-width: 9.5rem">
            <template #body="{ data }">
              <span class="table-date">{{ formatTradeDate(data.entryAt) }}</span>
            </template>
          </Column>

          <Column field="symbol" header="معامله" sortable style="min-width: 10rem">
            <template #body="{ data }">
              <div class="symbol-cell">
                <strong>{{ data.symbol || '—' }}</strong>
                <span>{{ data.timeframe || 'بدون تایم‌فریم' }}</span>
              </div>
            </template>
          </Column>

          <Column field="position" header="جهت" sortable style="min-width: 6.5rem">
            <template #body="{ data }">
              <span class="position-pill" :class="data.position === 'لانگ' ? 'position-long' : data.position === 'شورت' ? 'position-short' : 'position-spot'">
                {{ data.position || '—' }}
              </span>
            </template>
          </Column>

          <!-- ستون‌های داینامیک (قابل نمایش/مخفی) -->
          <Column
            v-for="col in visibleColumns"
            :key="col"
            :field="col"
            :header="columnHeaderMap[col]"
            sortable
            style="min-width: 8rem"
          >
            <template v-if="col === 'pnl'" #body="{ data }">
              <span class="pnl-value" :class="data.pnl > 0 ? 'positive' : data.pnl < 0 ? 'negative' : 'neutral'">
                {{ data.pnl > 0 ? '+' : '' }}{{ money(data.pnl) }} $
              </span>
            </template>
            <template v-else-if="numericFields.includes(col)" #body="{ data }">
              <span class="table-number">{{ money(data[col]) }}</span>
            </template>
            <template v-else #body="{ data }">
              <span class="table-text">{{ data[col] || '—' }}</span>
            </template>
          </Column>

          <Column header="عملیات" :exportable="false" style="width: 8.5rem; min-width: 8.5rem">
            <template #body="{ data }">
              <div class="table-actions">
                <button type="button" class="icon-action edit-action" :aria-label="`ویرایش معامله ${data.symbol || data.id}`" title="ویرایش" @click="editTrade(data)">
                  <Pencil :size="16" />
                </button>
                <button type="button" class="icon-action image-action" :aria-label="`مشاهده عکس معامله ${data.symbol || data.id}`" title="مشاهده عکس" :disabled="!data.entryImage && !data.exitImage" @click="openImagePreview(data, data.entryImage ? 'entryImage' : 'exitImage')">
                  <Eye :size="16" />
                </button>
                <button type="button" class="icon-action delete-action" :aria-label="`حذف معامله ${data.symbol || data.id}`" title="حذف معامله" @click="deleteTrade(data.id)">
                  <Trash2 :size="16" />
                </button>
              </div>
            </template>
          </Column>

          <!-- محتوای باز شدن سطر — بدون CSS Grid، با Flex -->
          <template #expansion="{ data }">
            <div class="trade-details">
              <div class="trade-detail-item"><span>قیمت ورود</span><strong>{{ money(data.entryPrice) }}</strong></div>
              <div class="trade-detail-item"><span>قیمت خروج</span><strong>{{ data.exitPrice ? money(data.exitPrice) : '—' }}</strong></div>
              <div class="trade-detail-item"><span>تعداد</span><strong>{{ data.quantity }}</strong></div>
              <div class="trade-detail-item"><span>اهرم</span><strong>{{ data.leverage || '—' }}</strong></div>
              <div class="trade-detail-item"><span>حد ضرر</span><strong>{{ data.stopLoss || '—' }}</strong></div>
              <div class="trade-detail-item"><span>حد سود</span><strong>{{ data.takeProfit || '—' }}</strong></div>
              <div class="trade-detail-item"><span>ریسک/ریوارد</span><strong>{{ data.rr ? data.rr.toFixed(2) : '—' }}</strong></div>
              <div class="trade-detail-item"><span>کارمزد</span><strong>{{ money(data.fees) }}</strong></div>
              <div class="trade-detail-item"><span>سرمایه</span><strong>{{ money(data.capital) }}</strong></div>
              <div class="trade-detail-item"><span>نتیجه R</span><strong>{{ data.resultR || '—' }}</strong></div>
              <div class="trade-detail-item"><span>تجمعی</span><strong>{{ money(data.cumulative) }}</strong></div>
              <div class="trade-detail-item"><span>افت از اوج</span><strong>{{ money(data.drawdown) }}</strong></div>
              <div class="trade-detail-item trade-detail-wide"><span>دلیل ورود</span><strong>{{ data.setup || '—' }}</strong></div>
              <div class="trade-detail-item trade-detail-wide"><span>اشتباه / نکته</span><strong>{{ data.mistake || '—' }}</strong></div>
            </div>
          </template>
        </DataTable>
      </section>

      <section class="market-performance">
        <div class="panel-heading"><div><h2>عملکرد بر اساس شرایط بازار</h2><p>مقایسه نتایج در بازارهای مختلف</p></div></div>
        <div class="condition-grid">
          <article v-for="condition in conditionStats" :key="condition.name" class="condition-card">
            <span>{{ condition.name }}</span><strong>{{ condition.count }} معامله</strong>
            <small>Win Rate: {{ condition.winRate.toFixed(1) }}%</small>
            <b :class="condition.pnl >= 0 ? 'positive' : 'negative'">{{ money(condition.pnl) }} $</b>
          </article>
        </div>
      </section>
    </main>

    <dialog ref="imageDialog" class="image-dialog" aria-labelledby="journal-image-title" @click.self="imageDialog?.close()" @close="imageTrade = null">
      <div v-if="imageTrade" class="image-dialog-content">
        <header class="image-dialog-header">
          <h2 id="journal-image-title">عکس‌های معامله <bdi dir="ltr">{{ imageTrade.symbol || '#' + imageTrade.id }}</bdi></h2>
          <button type="button" class="image-close" aria-label="بستن پیش‌نمایش" autofocus @click="imageDialog?.close()">×</button>
        </header>
        <div v-if="imageTrade.entryImage && imageTrade.exitImage" class="image-modes" role="group" aria-label="حالت نمایش عکس‌ها">
          <button v-for="field in imageFields" :key="field.key" type="button" :aria-pressed="imageMode === field.key" @click="imageMode = field.key">{{ field.label }}</button>
          <button type="button" :aria-pressed="imageMode === 'compare'" @click="imageMode = 'compare'">مقایسه</button>
        </div>
        <div class="image-frames" :class="{ comparing: imageMode === 'compare' }">
          <figure v-for="image in visibleImages" :key="image.key" class="image-frame">
            <figcaption>{{ image.label }}</figcaption>
            <img v-if="!failedImages.has(image.src)" :key="image.src" :src="image.src" :alt="image.label" @error="failedImages.add(image.src)">
            <p v-else class="image-error">این عکس بارگذاری نشد.</p>
          </figure>
        </div>
      </div>
    </dialog>

    <div v-if="formOpen" class="journal-modal" @click.self="formOpen = false">
      <section class="trade-form" dir="rtl">
        <header class="form-header">
          <div><h2>{{ editingId ? 'ویرایش معامله' : 'ثبت معامله جدید' }}</h2><p>اطلاعات معامله را مطابق ژورنال اکسل وارد کن.</p></div>
          <button type="button" class="close-form" @click="formOpen = false">×</button>
        </header>
        <form @submit.prevent="saveTrade">
          <div class="form-grid">
            <label>تاریخ و ساعت ورود<input v-model="form.entryAt" type="datetime-local" required></label>
            <label>نماد<input v-model="form.symbol" placeholder="BTC/USDT" required></label>
            <label>نوع پوزیشن<select v-model="form.position"><option>لانگ</option><option>شورت</option><option>اسپات</option></select></label>
            <label>تایم‌فریم<input v-model="form.timeframe" placeholder="مثلاً 1h"></label>
            <label class="wide-field">دلیل ورود (ستاپ)<input v-model="form.setup" placeholder="مثلاً شکست مقاومت"></label>
            <label>قیمت ورود<input v-model.number="form.entryPrice" type="number" step="any" min="0" required></label>
            <label>تعداد (کوین)<input v-model.number="form.quantity" type="number" step="any" min="0" required></label>
            <label>اهرم<input v-model.number="form.leverage" type="number" step="any" min="0"></label>
            <label>حد ضرر<input v-model.number="form.stopLoss" type="number" step="any"></label>
            <label>حد سود<input v-model.number="form.takeProfit" type="number" step="any"></label>
            <label>تاریخ و ساعت خروج<input v-model="form.exitAt" type="datetime-local"></label>
            <label>قیمت خروج<input v-model.number="form.exitPrice" type="number" step="any" min="0"></label>
            <label>کارمزد کل ($)<input v-model.number="form.fees" type="number" step="any" min="0"></label>
            <label>اشتباه / نکته<input v-model="form.mistake" placeholder="چه چیزی یاد گرفتی؟"></label>
            <label>شرایط بازار<select v-model="form.marketCondition"><option value="">انتخاب شرایط</option><option>صعودی</option><option>نزولی</option><option>رنج</option></select></label>
            <label v-for="field in imageFields" :key="field.key" class="form-image">
              {{ field.label }}
              <img v-if="form[field.key] && !failedImages.has(form[field.key])" :key="form[field.key]" :src="form[field.key]" alt="" @error="failedImages.add(form[field.key])">
              <input type="file" accept="image/*" @change="setImage($event, field.key)">
            </label>
          </div>
          <div class="calculation-preview">
            <div><span>ریسک به ریوارد</span><strong>{{ preview.rr }}</strong></div>
            <div><span>سرمایه واردشده</span><strong>{{ money(preview.capital) }} $</strong></div>
            <div><span>سود/زیان تخمینی</span><strong :class="preview.pnl >= 0 ? 'positive' : 'negative'">{{ form.exitPrice ? money(preview.pnl) + ' $' : 'پس از خروج محاسبه می‌شود' }}</strong></div>
          </div>
          <footer class="form-actions">
            <button type="button" class="journal-button secondary" @click="formOpen = false">انصراف</button>
            <button type="submit" class="journal-button primary" :disabled="saving || pendingImages > 0">ذخیره معامله</button>
          </footer>
        </form>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import MultiSelect from 'primevue/multiselect'
import { FilterMatchMode } from '@primevue/core/api'
import { ChevronDown, ChevronLeft, Download, Eye, Pencil, Search, Trash2 } from '@lucide/vue'
import axios from 'axios'
import { useToast } from '../composables/useToast.ts'
import { downloadFile } from '../services/download-file'
import { deleteJournalTrades, getJournalTrades, saveJournalTrade, type JournalTradeDto } from '../services/journal.service'
import { pullGitHub, pushGitHub, pushGitHubOnExit } from '../services/github-sync.service'

const { show } = useToast()
const emit = defineEmits<{ close: [] }>()

interface Trade {
  id: number
  updatedAt: string
  entryAt: string
  symbol: string
  position: 'لانگ' | 'شورت' | 'اسپات'
  timeframe: string
  setup: string
  entryPrice: number
  quantity: number
  leverage: number
  stopLoss: number
  takeProfit: number
  rr: number
  exitAt: string
  exitPrice: number
  fees: number
  pnl: number
  capital: number
  pnlPercent: number
  resultR: number
  mistake: string
  cumulative: number
  drawdown: number
  entryImage: string
  exitImage: string
  marketCondition: string
}

type TradeForm = Omit<Trade, 'id' | 'updatedAt' | 'rr' | 'pnl' | 'capital' | 'pnlPercent' | 'resultR' | 'cumulative' | 'drawdown'>

const trades = ref<Trade[]>([])
const loading = ref(true)
const loadError = ref(false)
const formOpen = ref(false)
const editingId = ref<number | null>(null)
const excelLoading = ref(false)
const saving = ref(false)
const syncing = ref(false)
const pendingImages = ref(0)
let originalTrade: Trade | undefined
let journalChanged = false
let reloadOnClose = false
let formVersion = 0
const journalNumber = new Intl.NumberFormat('fa-IR')
const selectedTrades = ref<Trade[]>([])
const expandedRows = ref<Record<string, boolean>>({})
const filters = ref({
  global: { value: null as string | null, matchMode: FilterMatchMode.CONTAINS },
})

let tradeRequest: AbortController | null = null

const allColumnOptions = [
  { label: 'قیمت ورود', value: 'entryPrice' },
  { label: 'قیمت خروج', value: 'exitPrice' },
  { label: 'تعداد', value: 'quantity' },
  { label: 'اهرم', value: 'leverage' },
  { label: 'حد ضرر', value: 'stopLoss' },
  { label: 'حد سود', value: 'takeProfit' },
  { label: 'سود/زیان', value: 'pnl' },
  { label: 'دلیل ورود', value: 'setup' },
  { label: 'نکته/اشتباه', value: 'mistake' },
  { label: 'تایم‌فریم', value: 'timeframe' },
  { label: 'کارمزد', value: 'fees' },
  { label: 'شرایط بازار', value: 'marketCondition' },
] as const

type DynamicColumn = typeof allColumnOptions[number]['value']

const visibleColumns = ref<DynamicColumn[]>(
  allColumnOptions.map(c => c.value).slice(0, 6),
)

const columnHeaderMap: Record<DynamicColumn, string> = Object.fromEntries(
  allColumnOptions.map(c => [c.value, c.label]),
) as Record<DynamicColumn, string>

const numericFields: DynamicColumn[] = [
  'entryPrice', 'exitPrice', 'quantity', 'leverage', 'stopLoss', 'takeProfit', 'fees',
]

const imageFields = [
  { key: 'entryImage', label: 'عکس ورود' },
  { key: 'exitImage', label: 'عکس خروج' },
] as const

type ImageField = typeof imageFields[number]['key']

const imageDialog = ref<HTMLDialogElement | null>(null)
const imageTrade = ref<Trade | null>(null)
const imageMode = ref<ImageField | 'compare'>('entryImage')
const failedImages = reactive(new Set<string>())

const visibleImages = computed(() =>
  imageFields
    .filter(field => imageMode.value === 'compare' || imageMode.value === field.key)
    .map(field => ({ ...field, src: imageTrade.value?.[field.key] || '' }))
    .filter(image => image.src),
)

async function openImagePreview(trade: Trade, field: ImageField) {
  const hasImages = Boolean(trade.entryImage || trade.exitImage)
  if (!hasImages) return
  imageTrade.value = trade
  imageMode.value = field
  await nextTick()
  imageDialog.value?.showModal()
}

function toggleExpanded(id: number) {
  const key = String(id)
  expandedRows.value = expandedRows.value[key] ? {} : { [key]: true }
}

const emptyForm = (): TradeForm => ({
  entryAt: '', symbol: '', position: 'لانگ', timeframe: '1h', setup: '',
  entryPrice: 0, quantity: 0, leverage: 1, stopLoss: 0, takeProfit: 0,
  exitAt: '', exitPrice: 0, fees: 0, mistake: '', entryImage: '', exitImage: '', marketCondition: '',
})

const form = reactive<TradeForm>(emptyForm())
const orderedTrades = computed(() => [...trades.value].sort((a, b) => a.id - b.id))
const closedTrades = computed(() => trades.value.filter(trade => trade.exitPrice > 0))

const stats = computed(() => {
  const wins = closedTrades.value.filter(t => t.pnl > 0)
  const losses = closedTrades.value.filter(t => t.pnl < 0)
  const netPnl = closedTrades.value.reduce((s, t) => s + t.pnl, 0)
  let peak = 0, maxDrawdown = 0
  for (const t of closedTrades.value) {
    peak = Math.max(peak, t.cumulative)
    maxDrawdown = Math.max(maxDrawdown, peak - t.cumulative)
  }
  return {
    closed: closedTrades.value.length,
    winRate: closedTrades.value.length ? (wins.length / closedTrades.value.length) * 100 : 0,
    netPnl,
    averageWin: wins.length ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 0,
    averageLoss: losses.length ? losses.reduce((s, t) => s + t.pnl, 0) / losses.length : 0,
    maxDrawdown,
  }
})

const conditionStats = computed(() =>
  ['صعودی', 'نزولی', 'رنج'].map(name => {
    const items = closedTrades.value.filter(t => t.marketCondition === name)
    const wins = items.filter(t => t.pnl > 0)
    return {
      name,
      count: items.length,
      winRate: items.length ? (wins.length / items.length) * 100 : 0,
      pnl: items.reduce((s, t) => s + t.pnl, 0),
    }
  }),
)

const preview = computed(() => {
  const direction = form.position === 'شورت' ? -1 : 1
  const risk = Math.abs(form.entryPrice - form.stopLoss) * form.quantity
  const reward = Math.abs(form.takeProfit - form.entryPrice) * form.quantity
  const pnl = form.exitPrice ? (form.exitPrice - form.entryPrice) * form.quantity * direction - form.fees : 0
  return {
    rr: risk ? (reward / risk).toFixed(2) : '—',
    capital: (form.entryPrice * form.quantity) / Math.max(form.leverage || 1, 1),
    pnl,
  }
})

function money(value: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(value || 0)
}

function formatTradeDate(value: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value.replace('T', ' ')
  return new Intl.DateTimeFormat('fa-IR', {
    year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(date)
}

function mapBackendTrade(item: JournalTradeDto): Trade {
  const n = (v: unknown): number => {
    if (v === null || v === undefined || v === '') return 0
    const parsed = Number(v)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return {
    id: n(item.id), updatedAt: item.updatedAt, entryAt: item.entryAt ?? '', symbol: item.symbol ?? '',
    position: item.position as Trade['position'], timeframe: item.timeframe ?? '',
    setup: item.setup ?? '', entryPrice: n(item.entryPrice), quantity: n(item.quantity),
    leverage: n(item.leverage), stopLoss: n(item.stopLoss), takeProfit: n(item.takeProfit),
    rr: n(item.rr), exitAt: item.exitAt ?? '', exitPrice: n(item.exitPrice),
    fees: n(item.fees), pnl: n(item.pnl), capital: n(item.capital),
    pnlPercent: n(item.pnlPercent), resultR: n(item.resultR),
    mistake: item.mistake ?? '', cumulative: n(item.cumulative), drawdown: n(item.drawdown),
    entryImage: item.entryImage ?? '', exitImage: item.exitImage ?? '',
    marketCondition: item.marketCondition ?? '',
  }
}

function recalculateSequence() {
  let cumulative = 0, peak = 0
  trades.value = [...trades.value].sort((a, b) => a.id - b.id).map(trade => {
    cumulative += trade.exitPrice > 0 ? trade.pnl : 0
    peak = Math.max(peak, cumulative)
    return { ...trade, cumulative, drawdown: Math.max(0, peak - cumulative) }
  })
}

function openCreate() {
  formVersion += 1
  originalTrade = undefined
  editingId.value = null
  Object.assign(form, emptyForm())
  formOpen.value = true
}

function editTrade(trade: Trade) {
  formVersion += 1
  originalTrade = trade
  editingId.value = trade.id
  Object.assign(form, {
    entryAt: trade.entryAt, symbol: trade.symbol, position: trade.position,
    timeframe: trade.timeframe, setup: trade.setup, entryPrice: trade.entryPrice,
    quantity: trade.quantity, leverage: trade.leverage, stopLoss: trade.stopLoss,
    takeProfit: trade.takeProfit, exitAt: trade.exitAt, exitPrice: trade.exitPrice,
    fees: trade.fees, mistake: trade.mistake, entryImage: trade.entryImage,
    exitImage: trade.exitImage, marketCondition: trade.marketCondition,
  })
  formOpen.value = true
}

async function saveTrade() {
  if (saving.value || syncing.value || pendingImages.value) return
  saving.value = true
  const previous = originalTrade
  const data = {
    ...form,
    entryPrice: Number(form.entryPrice), quantity: Number(form.quantity), leverage: Number(form.leverage),
    stopLoss: Number(form.stopLoss), takeProfit: Number(form.takeProfit),
    exitPrice: Number(form.exitPrice), fees: Number(form.fees),
    entryImage: form.entryImage === previous?.entryImage ? undefined : form.entryImage,
    exitImage: form.exitImage === previous?.exitImage ? undefined : form.exitImage,
  }
  try {
    const saved = mapBackendTrade(await saveJournalTrade(data, previous))
    journalChanged = true
    tradeRequest?.abort()
    trades.value = trades.value.filter(trade => trade.id !== saved.id).concat(saved)
    selectedTrades.value = selectedTrades.value.map(trade => trade.id === saved.id ? saved : trade)
    recalculateSequence()
    formOpen.value = false
    show(previous ? 'معامله با موفقیت ویرایش شد.' : 'معامله با موفقیت ثبت شد.', 'success')
  } catch (error) {
    show(getApiErrorMessage(error, 'ذخیره معامله ناموفق بود.'), 'error')
  } finally {
    saving.value = false
  }
}

async function removeTrades(rows: Trade[]) {
  if (saving.value || syncing.value) return
  saving.value = true
  try {
    await deleteJournalTrades(rows)
    journalChanged = true
    tradeRequest?.abort()
    const ids = new Set(rows.map(trade => trade.id))
    trades.value = trades.value.filter(trade => !ids.has(trade.id))
    selectedTrades.value = selectedTrades.value.filter(trade => !ids.has(trade.id))
    for (const id of ids) delete expandedRows.value[String(id)]
    recalculateSequence()
    show('معاملات حذف شدند.', 'success')
  } catch (error) {
    show(getApiErrorMessage(error, 'حذف معامله ناموفق بود.'), 'error')
  } finally {
    saving.value = false
  }
}

function deleteTrade(id: number) {
  const trade = trades.value.find(item => item.id === id)
  if (trade && window.confirm('این معامله حذف شود؟')) void removeTrades([trade])
}

function deleteSelectedTrades() {
  if (!selectedTrades.value.length) return
  if (window.confirm('معاملات انتخاب‌شده حذف شوند؟')) void removeTrades([...selectedTrades.value])
}

function setImage(event: Event, field: ImageField) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > 2 * 1024 * 1024 || !/^image\/(png|jpeg|gif|webp|avif)$/.test(file.type)) {
    show('یک تصویر معتبر با حجم حداکثر ۲ مگابایت انتخاب کنید.', 'error')
    return
  }
  const version = formVersion
  const reader = new FileReader()
  pendingImages.value += 1
  reader.onload = () => {
    if (version === formVersion && formOpen.value && input.files?.[0] === file && typeof reader.result === 'string') {
      form[field] = reader.result
    }
  }
  reader.onerror = () => show('خواندن تصویر ناموفق بود.', 'error')
  reader.onloadend = () => { pendingImages.value -= 1 }
  reader.readAsDataURL(file)
}

function getApiErrorMessage(error: unknown, fallback = 'خطایی هنگام وارد کردن فایل رخ داد.'): string {
  if (axios.isAxiosError(error)) {
    const d = error.response?.data
    if (typeof d === 'string') return d
    if (typeof d?.detail === 'string') return d.detail
    if (typeof d?.message === 'string') return d.message
    if (Array.isArray(d?.detail)) return d.detail.map((i: { msg?: string }) => i.msg).filter(Boolean).join('، ')
  }
  return fallback
}

async function selectExcel(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  const ext = file.name.split('.').pop()?.toLowerCase()
  if (!ext || !['xlsx', 'xls'].includes(ext)) {
    show('فرمت فایل باید Excel باشد.', 'error')
    input.value = ''
    return
  }
  excelLoading.value = true
  const fd = new FormData()
  fd.append('file', file)
  try {
    const r = await axios.post('/api/journal/import', fd)
    const msg = r.data?.message || r.data?.detail || ''
    if (String(msg).includes('قبلاً')) { show(String(msg), 'error'); return }
    journalChanged = true
    show(String(msg || 'فایل با موفقیت وارد شد.'), 'success')
    await fetchTrades()
  } catch (e) {
    show(getApiErrorMessage(e), 'error')
  } finally {
    excelLoading.value = false
    input.value = ''
  }
}

const csvColumns: { key: keyof Trade; label: string }[] = [
  { key: 'id', label: 'شناسه' }, { key: 'entryAt', label: 'تاریخ ورود' },
  { key: 'symbol', label: 'نماد' }, { key: 'position', label: 'پوزیشن' },
  { key: 'timeframe', label: 'تایم‌فریم' }, { key: 'setup', label: 'دلیل ورود' },
  { key: 'entryPrice', label: 'قیمت ورود' }, { key: 'quantity', label: 'تعداد' },
  { key: 'leverage', label: 'اهرم' }, { key: 'stopLoss', label: 'حد ضرر' },
  { key: 'takeProfit', label: 'حد سود' }, { key: 'rr', label: 'R:R' },
  { key: 'exitAt', label: 'تاریخ خروج' }, { key: 'exitPrice', label: 'قیمت خروج' },
  { key: 'fees', label: 'کارمزد' }, { key: 'pnl', label: 'سود/زیان' },
  { key: 'capital', label: 'سرمایه' }, { key: 'pnlPercent', label: 'درصد سود' },
  { key: 'resultR', label: 'نتیجه R' }, { key: 'mistake', label: 'اشتباه/نکته' },
  { key: 'cumulative', label: 'تجمعی' }, { key: 'drawdown', label: 'افت' },
  { key: 'marketCondition', label: 'شرایط بازار' },
]

function csvCell(v: unknown): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`
}

function exportCsv() {
  if (!orderedTrades.value.length) {
    show('معامله‌ای برای خروجی گرفتن وجود ندارد.', 'error')
    return
  }
  const rows = [
    csvColumns.map(c => csvCell(c.label)).join(','),
    ...orderedTrades.value.map(t => csvColumns.map(c => csvCell(t[c.key])).join(',')),
  ]
  const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  if (downloadFile(blob, 'journal.csv')) {
    show('فایل CSV ذخیره شد.', 'success')
  }
}

async function fetchTrades() {
  tradeRequest?.abort()
  const req = new AbortController()
  tradeRequest = req
  loading.value = true
  loadError.value = false
  try {
    const loaded: Trade[] = []
    let total = 0
    do {
      const batch = await getJournalTrades({ limit: 500, offset: loaded.length }, req.signal)
      if (req.signal.aborted) return
      if (!Array.isArray(batch?.trades)) throw new Error('ساختار نامعتبر')
      if (!batch.trades.length) { total = loaded.length; break }
      loaded.push(...batch.trades.map(mapBackendTrade))
      total = Number(batch.total) || loaded.length
    } while (loaded.length < total)
    trades.value = loaded
    selectedTrades.value = []
    expandedRows.value = {}
    failedImages.clear()
    recalculateSequence()
  } catch (e) {
    if (req.signal.aborted) return
    loadError.value = true
    const msg = axios.isAxiosError(e) ? e.response?.data?.detail || 'خطای سرور' : e instanceof Error ? e.message : 'خطای ناشناخته'
    show(String(msg), 'error')
  } finally {
    if (tradeRequest === req) { tradeRequest = null; loading.value = false }
  }
}

async function syncNow() {
  if (syncing.value || saving.value || excelLoading.value) return
  syncing.value = true
  try {
    const pulled = await pullGitHub()
    if (pulled.changed) {
      reloadOnClose = true
      await fetchTrades()
    }
    const pushed = await pushGitHub()
    journalChanged = false
    show(pushed.message, 'success')
  } catch (error) {
    show(error instanceof Error ? error.message : 'همگام‌سازی ناموفق بود.', 'error')
  } finally {
    syncing.value = false
  }
}

function closeJournal() {
  if (reloadOnClose) window.location.reload()
  else emit('close')
}

onMounted(fetchTrades)
onBeforeUnmount(() => {
  tradeRequest?.abort()
  if (journalChanged) pushGitHubOnExit()
})
</script>

<style scoped>
/* ===== استایل‌های سراسری صفحه (همان قالب رنگی شما) ===== */
.journal-page { position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; color: var(--tv-text-primary); background: var(--tv-bg-primary); font-size: 13px; }
.journal-header { display: flex; align-items: center; justify-content: space-between; gap: 18px; min-height: 76px; padding: 12px 22px; border-bottom: 1px solid var(--tv-border-color); background: var(--tv-bg-secondary); }
.journal-brand { display: flex; align-items: center; gap: 20px; }
.journal-brand h1 { margin: 0; font-size: 19px; }
.journal-brand p, .panel-heading p, .form-header p { margin: 3px 0 0; color: var(--tv-text-secondary); font-size: 12px; }
.back-button { color: var(--tv-text-secondary); white-space: nowrap; }
.back-button:hover { color: var(--tv-accent); }
.header-actions { display: flex; align-items: center; gap: 8px; }
.journal-button { display: inline-flex; align-items: center; justify-content: center; min-height: 35px; padding: 0 13px; border: 1px solid var(--tv-border-color); border-radius: 5px; font-size: 12px; cursor: pointer; }
.journal-button.primary { color: white; background: #2962ff; border-color: #2962ff; }
.journal-button.secondary { color: var(--tv-text-primary); background: var(--tv-surface); }
.journal-button:hover { filter: brightness(1.12); }
.journal-content { flex: 1; min-height: 0; overflow: auto; padding: 20px; }
.journal-stats { display: grid; grid-template-columns: repeat(6, minmax(130px, 1fr)); gap: 10px; margin-bottom: 18px; }
.stat-card, .journal-panel, .market-performance, .condition-card { border: 1px solid var(--tv-border-color); border-radius: 7px; background: var(--tv-bg-secondary); }
.stat-card { display: flex; flex-direction: column; gap: 7px; padding: 14px; min-height: 105px; }
.stat-card span, .condition-card span { color: var(--tv-text-secondary); font-size: 11px; }
.stat-card strong { font-size: 20px; direction: ltr; text-align: right; }
.stat-card small, .condition-card small { color: var(--tv-text-secondary); font-size: 10px; }
.positive { color: var(--tv-up-color) !important; }
.negative { color: var(--tv-down-color) !important; }
.journal-panel, .market-performance { margin-bottom: 18px; overflow: hidden; }
.panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 15px 17px; }
.panel-heading h2 { margin: 0; font-size: 15px; }
.trade-count { color: var(--tv-text-secondary); font-size: 11px; padding: 7px 10px; border: 1px solid var(--tv-border-color); border-radius: 8px; background: var(--tv-surface); white-space: nowrap; }
.empty-state { display: grid; justify-items: center; align-content: center; gap: 10px; min-height: 175px; padding: 16px; border-top: 1px solid var(--tv-border-color); color: var(--tv-text-secondary); text-align: center; }

/* ===== جدول ژورنال: همان قالب رنگی شما ===== */
.journal-table-heading { align-items: center; flex-wrap: wrap; padding: 18px 20px; }
.journal-table-heading h2 { font-size: 16px; font-weight: 700; letter-spacing: -0.2px; }
.journal-table-tools { display: flex; align-items: center; justify-content: flex-start; flex-wrap: wrap; gap: 10px; }
.journal-search { display: flex; align-items: center; gap: 9px; width: min(280px, 100%); min-height: 39px; padding: 0 12px; border: 1px solid var(--tv-border-color); border-radius: 9px; color: var(--tv-text-secondary); background: var(--tv-surface); }
.journal-search:focus-within { border-color: var(--tv-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--tv-accent) 14%, transparent); }
.journal-search :deep(.p-inputtext) { width: 100%; min-width: 0; padding: 0; border: 0; outline: 0; color: var(--tv-text-primary); background: transparent; box-shadow: none; font: inherit; font-size: 12px; }
.journal-search :deep(.p-inputtext::placeholder) { color: var(--tv-text-secondary); }
.column-picker { min-height: 39px; border-color: var(--tv-border-color); color: var(--tv-text-primary); background: var(--tv-surface); border-radius: 9px; font-size: 12px; max-width: 220px; }
.column-picker :deep(.p-multiselect-label) { color: var(--tv-text-secondary); font-size: 12px; padding-block: 8px; }
.export-button { gap: 8px; min-height: 39px; border-radius: 9px; }

.journal-panel :deep(.p-datatable) { color: var(--tv-text-primary); background: transparent; }
.journal-panel :deep(.p-datatable-table-container) { border-top: 1px solid var(--tv-border-color); }
.journal-panel :deep(.p-datatable-thead > tr > th) { padding: 15px 16px; border: 0; border-bottom: 1px solid var(--tv-border-color); color: var(--tv-text-secondary); background: var(--tv-bg-secondary); font-size: 11px; font-weight: 700; white-space: nowrap; }
.journal-panel :deep(.p-datatable-tbody > tr) { color: var(--tv-text-primary); background: transparent; transition: background 140ms ease; }
.journal-panel :deep(.p-datatable-tbody > tr:nth-child(even)) { background: color-mix(in srgb, var(--tv-surface) 40%, transparent); }
.journal-panel :deep(.p-datatable-tbody > tr:hover) { background: color-mix(in srgb, var(--tv-accent) 8%, var(--tv-bg-secondary)); }
.journal-panel :deep(.p-datatable-tbody > tr > td) { padding: 14px 16px; border: 0; border-bottom: 1px solid color-mix(in srgb, var(--tv-border-color) 72%, transparent); font-size: 12px; vertical-align: middle; }
.journal-panel :deep(.p-sortable-column:not(.p-datatable-column-sorted):hover) { color: var(--tv-text-primary); background: var(--tv-surface); }
.journal-panel :deep(.p-sortable-column .p-sortable-column-icon) { width: 11px; height: 11px; color: var(--tv-text-secondary); }
.journal-panel :deep(.p-datatable .p-paginator) { display: flex; flex-wrap: wrap; gap: 5px; padding: 13px 16px; border: 0; border-top: 1px solid var(--tv-border-color); color: var(--tv-text-secondary); background: transparent; direction: rtl; }
.journal-panel :deep(.p-paginator .p-paginator-page), .journal-panel :deep(.p-paginator .p-paginator-prev), .journal-panel :deep(.p-paginator .p-paginator-next) { min-width: 31px; height: 31px; border-radius: 7px; color: var(--tv-text-secondary); }
.journal-panel :deep(.p-paginator .p-paginator-page.p-paginator-page-selected) { color: white; background: var(--tv-accent); }
.journal-panel :deep(.p-paginator .p-select) { min-height: 31px; border-color: var(--tv-border-color); color: var(--tv-text-primary); background: var(--tv-surface); }
.journal-panel :deep(.p-checkbox .p-checkbox-box) { border-color: color-mix(in srgb, var(--tv-border-color) 80%, white 10%); background: var(--tv-surface); }
.journal-panel :deep(.p-checkbox .p-checkbox-box.p-highlight) { border-color: var(--tv-accent); background: var(--tv-accent); }
.journal-panel :deep(.p-datatable-tbody > tr.p-datatable-row-expansion > td) { padding: 0; background: var(--tv-bg-primary); }

/* سلول‌ها */
.symbol-cell { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }
.symbol-cell strong { color: var(--tv-text-primary); font-size: 13px; font-weight: 700; direction: ltr; }
.symbol-cell span, .table-date { color: var(--tv-text-secondary); font-size: 10px; white-space: nowrap; }
.table-number, .table-text { color: var(--tv-text-primary); font-variant-numeric: tabular-nums; direction: ltr; display: inline-block; }
.position-pill { display: inline-flex; align-items: center; justify-content: center; min-width: 43px; padding: 5px 9px; border-radius: 6px; font-size: 10px; font-weight: 700; white-space: nowrap; }
.position-long { color: #22c58b; background: rgb(34 197 139 / 12%); }
.position-short { color: #f87171; background: rgb(248 113 113 / 12%); }
.position-spot { color: #60a5fa; background: rgb(96 165 250 / 12%); }
.pnl-value { display: inline-block; font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; direction: ltr; white-space: nowrap; }
.pnl-value.neutral { color: var(--tv-text-secondary); }
.table-actions { display: flex; align-items: center; gap: 4px; }
.icon-action { display: inline-flex; align-items: center; justify-content: center; width: 31px; height: 31px; border: 1px solid transparent; border-radius: 7px; color: var(--tv-text-secondary); background: transparent; cursor: pointer; transition: color 140ms ease, background 140ms ease, border-color 140ms ease; }
.icon-action:disabled { opacity: .3; cursor: not-allowed; }
.edit-action:hover { border-color: rgb(96 165 250 / 18%); color: #60a5fa; background: rgb(96 165 250 / 10%); }
.image-action:hover:not(:disabled) { border-color: rgb(167 139 250 / 18%); color: #a78bfa; background: rgb(167 139 250 / 10%); }
.delete-action:hover { border-color: rgb(248 113 113 / 18%); color: #f87171; background: rgb(248 113 113 / 10%); }
.expand-action:hover { color: var(--tv-accent); background: color-mix(in srgb, var(--tv-accent) 10%, transparent); }

/* ===== سطر باز شده — بدون Grid، با Flex ===== */
.trade-details {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 40px;
  padding: 16px 20px;
  background: var(--tv-bg-secondary);
}
.trade-detail-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 110px;
}
.trade-detail-item span { color: var(--tv-text-secondary); font-size: 11px; }
.trade-detail-item strong { color: var(--tv-text-primary); font-size: 13px; font-variant-numeric: tabular-nums; direction: ltr; }
.trade-detail-wide { flex: 1 1 280px; min-width: 240px; }

.table-loading { padding: 24px; color: var(--tv-text-secondary); text-align: center; }
.journal-panel :deep(.p-datatable-wrapper) { scrollbar-width: thin; }

/* ===== فرم و دیالوگ (بدون تغییر) ===== */
.calculation-preview { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 18px; padding: 13px; border: 1px solid var(--tv-border-color); border-radius: 6px; background: var(--tv-surface); }
.calculation-preview div { display: flex; flex-direction: column; gap: 5px; }
.calculation-preview span { color: var(--tv-text-secondary); font-size: 10px; }
.calculation-preview strong { font-size: 12px; }
.form-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
.journal-modal { position: fixed; inset: 0; z-index: 1100; display: grid; place-items: center; padding: 18px; background: #05070dcc; }
.trade-form { width: min(760px, 100%); max-height: 92vh; overflow: auto; padding: 20px; border: 1px solid var(--tv-border-color); border-radius: 9px; background: var(--tv-bg-secondary); box-shadow: 0 20px 70px #0009; }
.form-header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 18px; }
.form-header h2 { margin: 0; font-size: 17px; }
.close-form { color: var(--tv-text-secondary); font-size: 24px; }
.form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.form-grid label { display: flex; flex-direction: column; gap: 6px; color: var(--tv-text-secondary); font-size: 11px; }
.form-grid input, .form-grid select { width: 100%; min-width: 0; min-height: 35px; padding: 0 10px; border: 1px solid var(--tv-border-color); border-radius: 5px; color: var(--tv-text-primary); background: var(--tv-surface); font: inherit; }
.form-grid input[type="file"] { padding: 6px; }
.wide-field { grid-column: 1 / -1; }
.form-image img { width: 100%; height: 96px; border: 1px solid var(--tv-border-color); border-radius: 5px; background: var(--tv-bg-primary); object-fit: contain; }
.image-dialog { width: min(1120px, calc(100% - 32px)); max-width: none; max-height: 92dvh; margin: auto; padding: 0; overflow: auto; border: 1px solid var(--tv-border-color); border-radius: 12px; color: var(--tv-text-primary); background: var(--tv-bg-secondary); box-shadow: 0 20px 70px #0009; }
.image-dialog::backdrop { background: #05070dcc; }
.image-dialog-content { padding: 14px; }
.image-dialog-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.image-dialog-header h2 { margin: 0; overflow-wrap: anywhere; font-size: 16px; }
.image-close, .image-modes button { min-width: 40px; min-height: 40px; border: 1px solid var(--tv-border-color); border-radius: 6px; color: var(--tv-text-primary); background: var(--tv-surface); }
.image-close { font-size: 23px; line-height: 1; }
.image-modes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.image-modes button { padding: 0 12px; }
.image-modes button[aria-pressed="true"] { border-color: var(--tv-accent); color: var(--tv-accent); }
.image-frames { display: grid; gap: 10px; }
.image-frames.comparing { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.image-frame { display: grid; grid-template-rows: auto 1fr; margin: 0; overflow: hidden; border: 1px solid var(--tv-border-color); border-radius: 7px; background: var(--tv-bg-primary); }
.image-frame figcaption { padding: 6px 10px; border-bottom: 1px solid var(--tv-border-color); color: var(--tv-text-secondary); font-size: 12px; }
.image-frame img { display: block; align-self: center; width: 100%; max-height: 67dvh; object-fit: contain; }
.image-error { display: grid; place-items: center; min-height: 140px; margin: 0; padding: 10px; color: var(--tv-text-secondary); text-align: center; }
.condition-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; padding: 0 16px 16px; }
.condition-card { display: flex; flex-direction: column; gap: 7px; padding: 14px; }
.condition-card strong { font-size: 15px; }
.condition-card b { direction: ltr; text-align: right; }

@media (max-width: 1100px) { .journal-stats { grid-template-columns: repeat(3, minmax(130px, 1fr)); } }
@media (max-width: 700px) {
  .image-frames.comparing { grid-template-columns: minmax(0, 1fr); }
  .journal-header { align-items: flex-start; flex-direction: column; padding: 12px; }
  .journal-brand { gap: 10px; }
  .header-actions { width: 100%; flex-wrap: wrap; }
  .journal-content { padding: 10px; }
  .journal-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .condition-grid { grid-template-columns: 1fr; }
  .form-grid { grid-template-columns: 1fr; }
  .wide-field { grid-column: auto; }
  .calculation-preview { grid-template-columns: 1fr; }
  .trade-details { gap: 12px 20px; }
  .trade-detail-item { min-width: 90px; }
}
@media (max-width: 420px) {
  .journal-brand { align-items: flex-start; flex-direction: column-reverse; }
  .back-button { align-self: flex-start; }
  .header-actions > * { flex-basis: calc(50% - 5px); }
  .header-actions .journal-button.primary { flex-basis: 100%; }
  .journal-stats { grid-template-columns: minmax(0, 1fr); }
}
</style>
