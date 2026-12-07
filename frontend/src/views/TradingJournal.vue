<template>
  <div class="journal-page" dir="rtl">
    <header class="journal-header">
      <div class="journal-brand">
        <button class="back-button" type="button" @click="$emit('close')">← بازگشت به نمودار</button>
        <div>
          <h1>ژورنال معاملاتی</h1>
          <p>ثبت، بررسی و ارزیابی عملکرد معاملات</p>
        </div>
      </div>

      <div class="header-actions">
        <label class="journal-button secondary">
          انتخاب فایل Excel
          <input type="file" accept=".xlsx,.xls" hidden @change="selectExcel">
        </label>
        <button class="journal-button secondary" type="button" @click="exportCsv">
          خروجی CSV
        </button>
        <button class="journal-button primary" type="button" @click="openCreate">
          + ثبت معامله
        </button>
      </div>
    </header>

    <main class="journal-content">
      <section class="journal-stats">
        <article class="stat-card">
          <span>معاملات بسته‌شده</span>
          <strong>{{ stats.closed }}</strong>
          <small>تعداد معاملات تکمیل‌شده</small>
        </article>
        <article class="stat-card">
          <span>Win Rate</span>
          <strong>{{ stats.winRate.toFixed(1) }}%</strong>
          <small>درصد معاملات سودده</small>
        </article>
        <article class="stat-card">
          <span>سود / زیان خالص</span>
          <strong :class="stats.netPnl >= 0 ? 'positive' : 'negative'">
            {{ money(stats.netPnl) }}
          </strong>
          <small>دلار</small>
        </article>
        <article class="stat-card">
          <span>میانگین سود</span>
          <strong class="positive">{{ money(stats.averageWin) }}</strong>
          <small>برای معاملات سودده</small>
        </article>
        <article class="stat-card">
          <span>میانگین زیان</span>
          <strong class="negative">{{ money(stats.averageLoss) }}</strong>
          <small>برای معاملات زیان‌ده</small>
        </article>
        <article class="stat-card">
          <span>بیشترین افت سرمایه</span>
          <strong class="negative">{{ money(stats.maxDrawdown) }}</strong>
          <small>Drawdown</small>
        </article>
      </section>

      <section class="journal-panel">
        <div class="panel-heading">
          <div>
            <h2 id="journal-history" ref="historyHeading" tabindex="-1">تاریخچه معاملات</h2>
            <p>تمام معاملات ثبت‌شده و جزئیات عملکرد آن‌ها</p>
          </div>
          <span class="trade-count">{{ journalNumber.format(filteredTrades.length) }} معامله</span>
        </div>

        <div class="journal-filters">
          <input
              v-model="search"
              type="search"
              placeholder="جست‌وجوی نماد یا ستاپ..."
              aria-label="جست‌وجوی معامله"
          >
          <select v-model="positionFilter" aria-label="فیلتر نوع پوزیشن">
            <option value="">همه پوزیشن‌ها</option>
            <option value="لانگ">لانگ</option>
            <option value="شورت">شورت</option>
            <option value="اسپات">اسپات</option>
          </select>
          <select v-model="resultFilter" aria-label="فیلتر نتیجه">
            <option value="">همه نتایج</option>
            <option value="win">سودده</option>
            <option value="loss">زیان‌ده</option>
            <option value="open">باز</option>
          </select>
          <select v-model="marketFilter" aria-label="فیلتر شرایط بازار">
            <option value="">همه شرایط بازار</option>
            <option value="صعودی">صعودی</option>
            <option value="نزولی">نزولی</option>
            <option value="رنج">رنج</option>
          </select>
          <label v-if="!loading && !loadError && filteredTrades.length" class="page-size">
            تعداد در صفحه
            <select v-model.number="pageSize">
              <option v-for="size in pageSizes" :key="size" :value="size">{{ journalNumber.format(size) }}</option>
            </select>
          </label>
        </div>
        <div v-if="loading" class="empty-state" role="status">
          در حال دریافت معاملات از سرور…
        </div>
        <div v-else-if="loadError" class="empty-state" role="status">
          <strong>دریافت معاملات ناموفق بود.</strong>
          <button type="button" class="journal-button secondary" @click="fetchTrades">تلاش دوباره</button>
        </div>
        <div v-else-if="!filteredTrades.length" class="empty-state">
          <template v-if="hasFilters">
            <strong>معامله‌ای با این فیلترها پیدا نشد.</strong>
            <button type="button" class="journal-button secondary" @click="clearFilters">پاک کردن فیلترها</button>
          </template>
          <template v-else>
            <strong>هنوز معامله‌ای ثبت نشده است.</strong>
            <button type="button" class="journal-button primary" @click="openCreate">ثبت اولین معامله</button>
          </template>
        </div>
        <div v-else class="journal-table-scroll">
          <table class="journal-table" role="table" aria-labelledby="journal-history">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">معامله</th>
              <th scope="col" role="columnheader">ورود</th>
              <th scope="col" role="columnheader">خروج</th>
              <th scope="col" role="columnheader" class="priority-column">دلیل ورود</th>
              <th scope="col" role="columnheader" class="priority-column">نکته / اشتباه</th>
              <th scope="col" role="columnheader">سود / زیان</th>
              <th scope="col" role="columnheader">عکس‌های معامله</th>
              <th scope="col" role="columnheader">عملیات</th>
            </tr>
          </thead>
          <tbody v-for="trade in pageTrades" :key="trade.id" role="rowgroup">
            <tr class="trade-row" role="row">
              <th scope="row" role="rowheader" class="trade-identity">
                <div class="trade-symbol">
                  <bdi dir="ltr">{{ trade.symbol || '—' }}</bdi>
                  <bdi dir="ltr" class="trade-meta">#{{ trade.id }}</bdi>
                </div>
                <div class="trade-meta">
                  <span class="position-badge" :class="{ long: trade.position === 'لانگ', short: trade.position === 'شورت' }">
                    {{ trade.position }}
                  </span>
                  <bdi v-if="trade.timeframe" dir="ltr">{{ trade.timeframe }}</bdi>
                </div>
              </th>
              <td role="cell" class="trade-value">
                <span class="mobile-label" aria-hidden="true">ورود</span>
                <bdi dir="ltr">{{ money(trade.entryPrice) }}</bdi>
                <small><bdi dir="ltr">{{ trade.entryAt.replace('T', ' ') || '—' }}</bdi></small>
              </td>
              <td role="cell" class="trade-value">
                <span class="mobile-label" aria-hidden="true">خروج</span>
                <template v-if="trade.exitPrice || trade.exitAt">
                  <bdi dir="ltr">{{ trade.exitPrice ? money(trade.exitPrice) : '—' }}</bdi>
                  <small v-if="trade.exitAt"><bdi dir="ltr">{{ trade.exitAt.replace('T', ' ') }}</bdi></small>
                </template>
                <span v-else class="position-badge">باز</span>
              </td>
              <td role="cell" class="trade-priority trade-reason">
                <span class="mobile-label" aria-hidden="true">دلیل ورود</span>
                <span>{{ trade.setup || '—' }}</span>
              </td>
              <td role="cell" class="trade-priority trade-journal-note">
                <span class="mobile-label" aria-hidden="true">نکته / اشتباه</span>
                <span>{{ trade.mistake || '—' }}</span>
              </td>
              <td role="cell" class="trade-value trade-pnl">
                <span class="mobile-label" aria-hidden="true">سود / زیان</span>
                <div v-if="trade.exitPrice" class="pnl-values" :class="{ positive: trade.pnl > 0, negative: trade.pnl < 0 }">
                  <bdi dir="ltr">{{ money(trade.pnl) }} $</bdi>
                  <small><bdi dir="ltr">{{ trade.pnlPercent.toFixed(2) }}%</bdi></small>
                </div>
                <span v-else>—</span>
              </td>
              <td role="cell" class="trade-images">
                <div class="image-thumbnails">
                  <div v-for="field in imageFields" :key="field.key" class="thumbnail-item">
                    <button
                      v-if="trade[field.key] && !failedImages.has(trade[field.key])"
                      type="button"
                      class="image-thumbnail"
                      :aria-label="`مشاهده ${field.label} معامله ${trade.symbol || trade.id}`"
                      aria-haspopup="dialog"
                      @click="openImagePreview(trade, field.key)"
                    >
                      <img
                        :key="trade[field.key]"
                        :src="trade[field.key]"
                        alt=""
                        loading="lazy"
                        decoding="async"
                        @error="failedImages.add(trade[field.key])"
                      >
                      <span>{{ field.label }}</span>
                    </button>
                    <div v-else class="image-thumbnail thumbnail-empty">
                      <span class="thumbnail-placeholder">{{ trade[field.key] ? 'خطای تصویر' : 'بدون عکس' }}</span>
                      <span>{{ field.label }}</span>
                    </div>
                  </div>
                </div>
              </td>
              <td role="cell" class="trade-actions">
                <div class="row-actions">
                  <button
                    type="button"
                    class="details-toggle"
                    :aria-expanded="expandedTradeId === trade.id"
                    :aria-controls="expandedTradeId === trade.id ? `trade-details-${trade.id}` : undefined"
                    @click="expandedTradeId = expandedTradeId === trade.id ? null : trade.id"
                  >
                    جزئیات <span class="details-chevron" aria-hidden="true"></span>
                  </button>
                  <button type="button" @click="editTrade(trade)">ویرایش</button>
                  <button type="button" class="delete-action" @click="deleteTrade(trade.id)">حذف</button>
                </div>
              </td>
            </tr>
            <tr
              v-if="expandedTradeId === trade.id"
              :id="`trade-details-${trade.id}`"
              class="trade-details"
              role="row"
            >
              <td colspan="8" role="cell">
                <dl class="details-grid">
                  <div><dt>دلیل ورود (ستاپ)</dt><dd>{{ trade.setup || '—' }}</dd></div>
                  <div><dt>شرایط بازار</dt><dd>{{ trade.marketCondition || '—' }}</dd></div>
                  <div><dt>تعداد</dt><dd><bdi dir="ltr">{{ trade.quantity }}</bdi></dd></div>
                  <div><dt>اهرم</dt><dd><bdi dir="ltr">{{ trade.leverage || '—' }}</bdi></dd></div>
                  <div><dt>حد ضرر</dt><dd><bdi dir="ltr">{{ trade.stopLoss || '—' }}</bdi></dd></div>
                  <div><dt>حد سود</dt><dd><bdi dir="ltr">{{ trade.takeProfit || '—' }}</bdi></dd></div>
                  <div><dt>ریسک به ریوارد</dt><dd><bdi dir="ltr">{{ trade.rr ? trade.rr.toFixed(2) : '—' }}</bdi></dd></div>
                  <div><dt>کارمزد ($)</dt><dd><bdi dir="ltr">{{ money(trade.fees) }}</bdi></dd></div>
                  <div><dt>سرمایه واردشده ($)</dt><dd><bdi dir="ltr">{{ money(trade.capital) }}</bdi></dd></div>
                  <div><dt>نتیجه R</dt><dd><bdi dir="ltr">{{ trade.resultR || '—' }}</bdi></dd></div>
                  <div><dt>تجمعی ($)</dt><dd><bdi dir="ltr">{{ money(trade.cumulative) }}</bdi></dd></div>
                  <div><dt>افت از اوج ($)</dt><dd><bdi dir="ltr">{{ money(trade.drawdown) }}</bdi></dd></div>
                  <div class="trade-note"><dt>اشتباه / نکته</dt><dd>{{ trade.mistake || '—' }}</dd></div>
                </dl>
              </td>
            </tr>
          </tbody>
        </table>
        </div>
        <footer v-if="!loading && !loadError && pageTrades.length" class="journal-pagination">
          <p class="page-range" role="status">
            {{ journalNumber.format(pageStart + 1) }} تا {{ journalNumber.format(pageStart + pageTrades.length) }}
            از {{ journalNumber.format(filteredTrades.length) }} معامله
          </p>
          <nav v-if="pageCount > 1" class="page-controls" aria-label="صفحه‌بندی معاملات">
            <button type="button" class="journal-button secondary" :disabled="currentPage === 1" @click="goToPage(currentPage - 1)">
              قبلی
            </button>
            <label class="page-picker">
              صفحه
              <select :value="currentPage" @change="goToPage(Number(($event.target as HTMLSelectElement).value))">
                <option v-for="page in pageCount" :key="page" :value="page">{{ journalNumber.format(page) }}</option>
              </select>
            </label>
            <span>از {{ journalNumber.format(pageCount) }}</span>
            <button type="button" class="journal-button secondary" :disabled="currentPage === pageCount" @click="goToPage(currentPage + 1)">
              بعدی
            </button>
          </nav>
        </footer>
      </section>

      <section class="market-performance">
        <div class="panel-heading">
          <div>
            <h2>عملکرد بر اساس شرایط بازار</h2>
            <p>مقایسه نتایج در بازارهای مختلف</p>
          </div>
        </div>
        <div class="condition-grid">
          <article v-for="condition in conditionStats" :key="condition.name" class="condition-card">
            <span>{{ condition.name }}</span>
            <strong>{{ condition.count }} معامله</strong>
            <small>Win Rate: {{ condition.winRate.toFixed(1) }}%</small>
            <b :class="condition.pnl >= 0 ? 'positive' : 'negative'">{{ money(condition.pnl) }} $</b>
          </article>
        </div>
      </section>
    </main>

    <dialog
      ref="imageDialog"
      class="image-dialog"
      aria-labelledby="journal-image-title"
      @click.self="imageDialog?.close()"
      @close="imageTrade = null"
    >
      <div v-if="imageTrade" class="image-dialog-content">
        <header class="image-dialog-header">
          <h2 id="journal-image-title">عکس‌های معامله <bdi dir="ltr">{{ imageTrade.symbol || '#' + imageTrade.id }}</bdi></h2>
          <button type="button" class="image-close" aria-label="بستن پیش‌نمایش" autofocus @click="imageDialog?.close()">×</button>
        </header>
        <div v-if="imageTrade.entryImage && imageTrade.exitImage" class="image-modes" role="group" aria-label="حالت نمایش عکس‌ها">
          <button
            v-for="field in imageFields"
            :key="field.key"
            type="button"
            :aria-pressed="imageMode === field.key"
            @click="imageMode = field.key"
          >{{ field.label }}</button>
          <button type="button" :aria-pressed="imageMode === 'compare'" @click="imageMode = 'compare'">
            مقایسه
          </button>
        </div>
        <div class="image-frames" :class="{ comparing: imageMode === 'compare' }">
          <figure v-for="image in visibleImages" :key="image.key" class="image-frame">
            <figcaption>{{ image.label }}</figcaption>
            <img
              v-if="!failedImages.has(image.src)"
              :key="image.src"
              :src="image.src"
              :alt="image.label"
              @error="failedImages.add(image.src)"
            >
            <p v-else class="image-error">این عکس بارگذاری نشد.</p>
          </figure>
        </div>
      </div>
    </dialog>

    <div v-if="formOpen" class="journal-modal" @click.self="formOpen = false">
      <section class="trade-form" dir="rtl">
        <header class="form-header">
          <div>
            <h2>{{ editingId ? 'ویرایش معامله' : 'ثبت معامله جدید' }}</h2>
            <p>اطلاعات معامله را مطابق ژورنال اکسل وارد کن.</p>
          </div>
          <button type="button" class="close-form" @click="formOpen = false">×</button>
        </header>

        <form @submit.prevent="saveTrade">
          <div class="form-grid">
            <label>تاریخ و ساعت ورود
              <input v-model="form.entryAt" type="datetime-local" required>
            </label>
            <label>نماد
              <input v-model="form.symbol" placeholder="BTC/USDT" required>
            </label>
            <label>نوع پوزیشن
              <select v-model="form.position">
                <option>لانگ</option>
                <option>شورت</option>
                <option>اسپات</option>
              </select>
            </label>
            <label>تایم‌فریم
              <input v-model="form.timeframe" placeholder="مثلاً 1h">
            </label>
            <label class="wide-field">دلیل ورود (ستاپ)
              <input v-model="form.setup" placeholder="مثلاً شکست مقاومت">
            </label>
            <label>قیمت ورود
              <input v-model.number="form.entryPrice" type="number" step="any" min="0" required>
            </label>
            <label>تعداد (کوین)
              <input v-model.number="form.quantity" type="number" step="any" min="0" required>
            </label>
            <label>اهرم
              <input v-model.number="form.leverage" type="number" step="any" min="0">
            </label>
            <label>حد ضرر
              <input v-model.number="form.stopLoss" type="number" step="any">
            </label>
            <label>حد سود
              <input v-model.number="form.takeProfit" type="number" step="any">
            </label>
            <label>تاریخ و ساعت خروج
              <input v-model="form.exitAt" type="datetime-local">
            </label>
            <label>قیمت خروج
              <input v-model.number="form.exitPrice" type="number" step="any" min="0">
            </label>
            <label>کارمزد کل ($)
              <input v-model.number="form.fees" type="number" step="any" min="0">
            </label>
            <label>اشتباه / نکته
              <input v-model="form.mistake" placeholder="چه چیزی یاد گرفتی؟">
            </label>
            <label>شرایط بازار
              <select v-model="form.marketCondition">
                <option value="">انتخاب شرایط</option>
                <option>صعودی</option>
                <option>نزولی</option>
                <option>رنج</option>
              </select>
            </label>
            <label v-for="field in imageFields" :key="field.key" class="form-image">
              {{ field.label }}
              <img
                v-if="form[field.key] && !failedImages.has(form[field.key])"
                :key="form[field.key]"
                :src="form[field.key]"
                alt=""
                @error="failedImages.add(form[field.key])"
              >
              <input type="file" accept="image/*" @change="setImage($event, field.key)">
            </label>
          </div>

          <div class="calculation-preview">
            <div><span>ریسک به ریوارد</span><strong>{{ preview.rr }}</strong></div>
            <div><span>سرمایه واردشده</span><strong>{{ money(preview.capital) }} $</strong></div>
            <div><span>سود/زیان تخمینی</span><strong :class="preview.pnl >= 0 ? 'positive' : 'negative'">
              {{ form.exitPrice ? money(preview.pnl) + ' $' : 'پس از خروج محاسبه می‌شود' }}
            </strong></div>
          </div>

          <footer class="form-actions">
            <button type="button" class="journal-button secondary" @click="formOpen = false">انصراف</button>
            <button type="submit" class="journal-button primary">ذخیره معامله</button>
          </footer>
        </form>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch} from 'vue'
import axios from 'axios'
import {useToast} from "../composables/useToast.ts";
import {getJournalTrades} from '../services/journal.service'

const {show} = useToast()
defineEmits<{ close: [] }>()

interface Trade {
  id: number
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

type TradeForm = Omit<Trade, 'id' | 'rr' | 'pnl' | 'capital' | 'pnlPercent' | 'resultR' | 'cumulative' | 'drawdown'>

const trades = ref<Trade[]>([])
const loading = ref(true)
const loadError = ref(false)
const search = ref('')
const positionFilter = ref('')
const resultFilter = ref('')
const marketFilter = ref('')
const formOpen = ref(false)
const editingId = ref<number | null>(null)
const excelLoading = ref(false)
const expandedTradeId = ref<number | null>(null)
const historyHeading = ref<HTMLHeadingElement | null>(null)
const pageSizes = [5,10, 25, 50]
const pageSize = ref(pageSizes[0])
const currentPage = ref(1)
const journalNumber = new Intl.NumberFormat('fa-IR')
let tradeRequest: AbortController | null = null

const imageFields = [
  { key: 'entryImage', label: 'عکس ورود' },
  { key: 'exitImage', label: 'عکس خروج' },
] as const
type ImageField = typeof imageFields[number]['key']

const imageDialog = ref<HTMLDialogElement | null>(null)
const imageTrade = ref<Trade | null>(null)
const imageMode = ref<ImageField | 'compare'>('entryImage')
const failedImages = reactive(new Set<string>())

const visibleImages = computed(() => imageFields
    .filter(field => imageMode.value === 'compare' || imageMode.value === field.key)
    .map(field => ({ ...field, src: imageTrade.value?.[field.key] || '' }))
    .filter(image => image.src))

async function openImagePreview(trade: Trade, field: ImageField) {
  imageTrade.value = trade
  imageMode.value = field
  await nextTick()
  imageDialog.value?.showModal()
}

const hasFilters = computed(() => Boolean(
    search.value.trim() || positionFilter.value || resultFilter.value || marketFilter.value,
))

function clearFilters() {
  search.value = ''
  positionFilter.value = ''
  resultFilter.value = ''
  marketFilter.value = ''
}

const emptyForm = (): TradeForm => ({
  entryAt: '',
  symbol: '',
  position: 'لانگ',
  timeframe: '1h',
  setup: '',
  entryPrice: 0,
  quantity: 0,
  leverage: 1,
  stopLoss: 0,
  takeProfit: 0,
  exitAt: '',
  exitPrice: 0,
  fees: 0,
  mistake: '',
  entryImage: '',
  exitImage: '',
  marketCondition: '',
})

const form = reactive<TradeForm>(emptyForm())

function calculate(trade: TradeForm, id: number, previousCumulative = 0): Trade {
  const direction = trade.position === 'شورت' ? -1 : 1
  const pnl = trade.exitPrice
      ? (trade.exitPrice - trade.entryPrice) * trade.quantity * direction - trade.fees
      : 0
  const capital = trade.entryPrice * trade.quantity / Math.max(trade.leverage || 1, 1)
  const risk = Math.abs(trade.entryPrice - trade.stopLoss) * trade.quantity
  const reward = Math.abs(trade.takeProfit - trade.entryPrice) * trade.quantity
  const cumulative = previousCumulative + pnl
  const peak = trades.value.reduce((max, item) => Math.max(max, item.cumulative), Math.max(0, cumulative))

  return {
    ...trade,
    id,
    rr: risk > 0 ? reward / risk : 0,
    pnl,
    capital,
    pnlPercent: capital > 0 ? pnl / capital * 100 : 0,
    resultR: risk > 0 && trade.exitPrice ? pnl / risk : 0,
    cumulative,
    drawdown: Math.max(0, cumulative - peak),
  }
}

const orderedTrades = computed(() => [...trades.value].sort((a, b) => a.id - b.id))

const filteredTrades = computed(() => orderedTrades.value.filter(trade => {
  const query = search.value.trim().toLowerCase()
  const matchesSearch = !query ||
      trade.symbol.toLowerCase().includes(query) ||
      trade.setup.toLowerCase().includes(query)
  const matchesPosition = !positionFilter.value || trade.position === positionFilter.value
  const matchesMarket = !marketFilter.value || trade.marketCondition === marketFilter.value
  const matchesResult = !resultFilter.value ||
      (resultFilter.value === 'open' && !trade.exitPrice) ||
      (resultFilter.value === 'win' && trade.exitPrice > 0 && trade.pnl > 0) ||
      (resultFilter.value === 'loss' && trade.exitPrice > 0 && trade.pnl < 0)

  return matchesSearch && matchesPosition && matchesMarket && matchesResult
}))

const pageCount = computed(() => Math.max(1, Math.ceil(filteredTrades.value.length / pageSize.value)))
const pageStart = computed(() => (currentPage.value - 1) * pageSize.value)
const pageTrades = computed(() => filteredTrades.value.slice(pageStart.value, pageStart.value + pageSize.value))

watch([search, positionFilter, resultFilter, marketFilter, pageSize], () => {
  currentPage.value = 1
})
watch(pageCount, count => {
  currentPage.value = Math.min(currentPage.value, count)
})

async function goToPage(page: number) {
  if (page < 1 || page > pageCount.value || page === currentPage.value) return
  currentPage.value = page
  expandedTradeId.value = null
  await nextTick()
  historyHeading.value?.focus({preventScroll: true})
  historyHeading.value?.scrollIntoView({block: 'start'})
}

const closedTrades = computed(() => trades.value.filter(trade => trade.exitPrice > 0))
const stats = computed(() => {
  const wins = closedTrades.value.filter(trade => trade.pnl > 0)
  const losses = closedTrades.value.filter(trade => trade.pnl < 0)
  const netPnl = closedTrades.value.reduce((sum, trade) => sum + trade.pnl, 0)
  const cumulative = closedTrades.value.map(trade => trade.cumulative)
  let peak = 0
  let maxDrawdown = 0

  for (const value of cumulative) {
    peak = Math.max(peak, value)
    maxDrawdown = Math.max(maxDrawdown, peak - value)
  }

  return {
    closed: closedTrades.value.length,
    winRate: closedTrades.value.length ? wins.length / closedTrades.value.length * 100 : 0,
    netPnl,
    averageWin: wins.length ? wins.reduce((sum, trade) => sum + trade.pnl, 0) / wins.length : 0,
    averageLoss: losses.length ? losses.reduce((sum, trade) => sum + trade.pnl, 0) / losses.length : 0,
    maxDrawdown,
  }
})

const conditionStats = computed(() => ['صعودی', 'نزولی', 'رنج'].map(name => {
  const items = closedTrades.value.filter(trade => trade.marketCondition === name)
  const wins = items.filter(trade => trade.pnl > 0)
  return {
    name,
    count: items.length,
    winRate: items.length ? wins.length / items.length * 100 : 0,
    pnl: items.reduce((sum, trade) => sum + trade.pnl, 0),
  }
}))

const preview = computed(() => {
  const direction = form.position === 'شورت' ? -1 : 1
  const risk = Math.abs(form.entryPrice - form.stopLoss) * form.quantity
  const reward = Math.abs(form.takeProfit - form.entryPrice) * form.quantity
  const pnl = form.exitPrice
      ? (form.exitPrice - form.entryPrice) * form.quantity * direction - form.fees
      : 0
  return {
    rr: risk ? (reward / risk).toFixed(2) : '—',
    capital: form.entryPrice * form.quantity / Math.max(form.leverage || 1, 1),
    pnl,
  }
})

function mapBackendTrade(item: any): Trade {
  const numberValue = (value: unknown): number => {
    if (value === null || value === undefined || value === '') {
      return 0
    }

    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }

  return {
    id: numberValue(item.id),
    entryAt: item.entryAt ?? '',
    symbol: item.symbol ?? '',
    position: item.position ?? 'لانگ',
    timeframe: item.timeframe ?? '',
    setup: item.setup ?? '',

    entryPrice: numberValue(item.entryPrice),
    quantity: numberValue(item.quantity),
    leverage: numberValue(item.leverage),
    stopLoss: numberValue(item.stopLoss),
    takeProfit: numberValue(item.takeProfit),
    rr: numberValue(item.rr),

    exitAt: item.exitAt ?? '',
    exitPrice: numberValue(item.exitPrice),
    fees: numberValue(item.fees),
    pnl: numberValue(item.pnl),
    capital: numberValue(item.capital),
    pnlPercent: numberValue(item.pnlPercent),
    resultR: numberValue(item.resultR),

    mistake: item.mistake ?? '',
    cumulative: numberValue(item.cumulative),
    drawdown: numberValue(item.drawdown),

    entryImage: item.entryImage ?? '',
    exitImage: item.exitImage ?? '',
    marketCondition: item.marketCondition ?? '',
  }
}

async function fetchTrades() {
  tradeRequest?.abort()
  const request = new AbortController()
  tradeRequest = request
  loading.value = true
  loadError.value = false

  try {
    const loadedTrades: Trade[] = []
    let total: number
    do {
      const batch = await getJournalTrades({limit: 500, offset: loadedTrades.length}, request.signal)
      if (request.signal.aborted) return
      if (!Array.isArray(batch?.trades)) {
        throw new Error('ساختار پاسخ سرور معتبر نیست.')
      }
      if (!batch.trades.length) break
      loadedTrades.push(...batch.trades.map(mapBackendTrade))
      total = batch.total
    } while (loadedTrades.length < total)

    trades.value = loadedTrades
    failedImages.clear()
  } catch (error) {
    if (request.signal.aborted) return
    loadError.value = true
    console.error('Failed to fetch journal trades:', error)

    const message = axios.isAxiosError(error)
        ? error.response?.data?.detail || 'دریافت معاملات از سرور ناموفق بود.'
        : error instanceof Error
            ? error.message
            : 'خطایی هنگام دریافت معاملات رخ داد.'

    show(String(message), 'error')

  } finally {
    if (tradeRequest === request) {
      tradeRequest = null
      loading.value = false
    }
  }
}

function money(value: number): string {
  return new Intl.NumberFormat('en-US', {maximumFractionDigits: 4}).format(value || 0)
}

function openCreate() {
  editingId.value = null
  Object.assign(form, emptyForm())
  formOpen.value = true
}

function editTrade(trade: Trade) {
  editingId.value = trade.id
  Object.assign(form, {
    entryAt: trade.entryAt,
    symbol: trade.symbol,
    position: trade.position,
    timeframe: trade.timeframe,
    setup: trade.setup,
    entryPrice: trade.entryPrice,
    quantity: trade.quantity,
    leverage: trade.leverage,
    stopLoss: trade.stopLoss,
    takeProfit: trade.takeProfit,
    exitAt: trade.exitAt,
    exitPrice: trade.exitPrice,
    fees: trade.fees,
    mistake: trade.mistake,
    entryImage: trade.entryImage,
    exitImage: trade.exitImage,
    marketCondition: trade.marketCondition,
  })
  formOpen.value = true
}

function saveTrade() {
  const data = {...form}

  if (editingId.value !== null) {
    const index = trades.value.findIndex(
        trade => trade.id === editingId.value
    )

    if (index >= 0) {
      trades.value[index] = calculate(data, editingId.value)
      show('معامله با موفقیت ویرایش شد.', 'success')
    }
  } else {
    const id = trades.value.reduce((maxId, trade) => Math.max(maxId, trade.id), 0) + 1
    trades.value.push(calculate(data, id))
    const index = filteredTrades.value.findIndex(trade => trade.id === id)
    if (index >= 0) currentPage.value = Math.floor(index / pageSize.value) + 1
    show('معامله با موفقیت ثبت شد.', 'success')
  }

  recalculateSequence()
  formOpen.value = false
}

function recalculateSequence() {
  let cumulative = 0
  trades.value = [...trades.value]
      .sort((a, b) => a.id - b.id)
      .map(trade => {
        cumulative += trade.exitPrice ? trade.pnl : 0
        return {...trade, cumulative}
      })

  let peak = 0
  trades.value = trades.value.map(trade => {
    peak = Math.max(peak, trade.cumulative)
    return {...trade, drawdown: Math.max(0, peak - trade.cumulative)}
  })
}

function deleteTrade(id: number) {
  if (!window.confirm('این معامله حذف شود؟')) return

  trades.value = trades.value.filter(trade => trade.id !== id)
  if (expandedTradeId.value === id) expandedTradeId.value = null
  recalculateSequence()

  show('معامله با موفقیت حذف شد.', 'success')
}

function setImage(event: Event, field: ImageField) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (file) form[field] = URL.createObjectURL(file)
}

function getApiErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data

    if (typeof data === 'string') {
      return data
    }

    if (typeof data?.detail === 'string') {
      return data.detail
    }

    if (typeof data?.message === 'string') {
      return data.message
    }

    if (Array.isArray(data?.detail)) {
      return data.detail
          .map((item: { msg?: string }) => item.msg)
          .filter(Boolean)
          .join('، ')
    }
  }

  return 'خطایی هنگام وارد کردن فایل رخ داد.'
}

async function selectExcel(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]

  if (!file) return

  const allowedExtensions = ['xlsx', 'xls']
  const extension = file.name.split('.').pop()?.toLowerCase()

  if (!extension || !allowedExtensions.includes(extension)) {
    show('فرمت فایل باید Excel باشد.', 'error')
    input.value = ''
    return
  }

  excelLoading.value = true

  const formData = new FormData()
  formData.append('file', file)

  try {
    const response = await axios.post(
        '/api/journal/import',
        formData
    )

    const message =
        response.data?.message ||
        response.data?.detail ||
        ''

    const importId = response.data?.import_id

    if (message.includes('قبلاً وارد شده است')) {
      show(
          importId
              ? `این فایل قبلاً وارد شده است. شناسه واردسازی: ${importId}`
              : message,
          'error'
      )
      return
    }

    show(message || 'فایل با موفقیت وارد شد.', 'success')
    await fetchTrades()

  } catch (error: unknown) {
    show(getApiErrorMessage(error), 'error')
  } finally {
    excelLoading.value = false
    input.value = ''
  }
}


function exportCsv() {
  const columns: (keyof Trade)[] = [
    'id', 'entryAt', 'symbol', 'position', 'timeframe', 'setup',
    'entryPrice', 'quantity', 'leverage', 'stopLoss', 'takeProfit',
    'rr', 'exitAt', 'exitPrice', 'fees', 'pnl', 'capital',
    'pnlPercent', 'resultR', 'mistake', 'cumulative', 'drawdown',
    'entryImage', 'exitImage', 'marketCondition',
  ]
  const rows = [
    columns.join(','),
    ...orderedTrades.value.map(trade => columns.map(key =>
        `"${String(trade[key] ?? '').replace('"', '""')}"`
    ).join(',')),
  ]
  const blob = new Blob(['\uFEFF' + rows.join('\n')], {type: 'text/csv;charset=utf-8'})
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'trading-journal.csv'
  anchor.click()
  show('فایل CSV با موفقیت خروجی گرفته شد.', 'success')
  URL.revokeObjectURL(url)
}

onMounted(() => {
  fetchTrades()
})
onBeforeUnmount(() => tradeRequest?.abort())
</script>

<style scoped>
.journal-page {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--tv-text-primary);
  background: var(--tv-bg-primary);
  font-size: 13px;
}

.journal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  min-height: 76px;
  padding: 12px 22px;
  border-bottom: 1px solid var(--tv-border-color);
  background: var(--tv-bg-secondary);
}

.journal-brand {
  display: flex;
  align-items: center;
  gap: 20px;
}

.journal-brand h1 {
  margin: 0;
  font-size: 19px;
}

.journal-brand p, .panel-heading p, .form-header p {
  margin: 3px 0 0;
  color: var(--tv-text-secondary);
  font-size: 12px;
}

.back-button {
  color: var(--tv-text-secondary);
  white-space: nowrap;
}

.back-button:hover {
  color: var(--tv-accent);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.journal-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 35px;
  padding: 0 13px;
  border: 1px solid var(--tv-border-color);
  border-radius: 5px;
  font-size: 12px;
  cursor: pointer;
}

.journal-button.primary {
  color: white;
  background: #2962ff;
  border-color: #2962ff;
}

.journal-button.secondary {
  color: var(--tv-text-primary);
  background: var(--tv-surface);
}

.journal-button:hover {
  filter: brightness(1.12);
}

.journal-content {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 20px;
}

.journal-stats {
  display: grid;
  grid-template-columns: repeat(6, minmax(130px, 1fr));
  gap: 10px;
  margin-bottom: 18px;
}

.stat-card, .journal-panel, .market-performance, .condition-card {
  border: 1px solid var(--tv-border-color);
  border-radius: 7px;
  background: var(--tv-bg-secondary);
}

.stat-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 14px;
  min-height: 105px;
}

.stat-card span, .condition-card span {
  color: var(--tv-text-secondary);
  font-size: 11px;
}

.stat-card strong {
  font-size: 20px;
  direction: ltr;
  text-align: right;
}

.stat-card small, .condition-card small {
  color: var(--tv-text-secondary);
  font-size: 10px;
}

.positive {
  color: var(--tv-up-color) !important;
}

.negative {
  color: var(--tv-down-color) !important;
}

.journal-panel, .market-performance {
  margin-bottom: 18px;
  overflow: hidden;
}

.panel-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 17px;
}

.panel-heading h2 {
  margin: 0;
  font-size: 15px;
}

.trade-count {
  color: var(--tv-text-secondary);
  font-size: 11px;
}

.journal-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 0 16px 14px;
}

.journal-filters input, .journal-filters select, .journal-pagination select, .form-grid input, .form-grid select {
  min-height: 35px;
  padding: 0 10px;
  border: 1px solid var(--tv-border-color);
  border-radius: 5px;
  color: var(--tv-text-primary);
  background: var(--tv-surface);
  font: inherit;
}

.journal-filters input {
  width: min(270px, 100%);
}

.journal-filters select {
  min-width: 145px;
}

.page-size, .page-controls, .page-picker {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--tv-text-secondary);
}

.page-size {
  margin-inline-start: auto;
}

.page-size select {
  min-width: 0;
}

.journal-pagination {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 12px 16px;
  border-top: 1px solid var(--tv-border-color);
  color: var(--tv-text-secondary);
}

.page-controls {
  flex-wrap: wrap;
}

.page-range {
  margin: 0;
}

.page-controls button:disabled {
  opacity: .5;
  cursor: default;
  filter: none;
}

#journal-history {
  scroll-margin-block-start: 12px;
}

.journal-table-scroll {
  overflow-x: auto;
}

.journal-table {
  width: 100%;
  min-width: 1040px;
  border-collapse: collapse;
  text-align: start;
}

.journal-table th, .journal-table td {
  padding: 11px clamp(8px, 1.1vw, 18px);
  border-top: 1px solid var(--tv-border-color);
  text-align: start;
  vertical-align: middle;
}

.journal-table thead th {
  color: var(--tv-text-secondary);
  background: var(--tv-surface);
  font-size: 12px;
  font-weight: 600;
}

.trade-row:hover, .trade-row:focus-within {
  background: var(--tv-bg-hover);
}

.trade-identity {
  font-weight: 400;
}

.trade-symbol, .trade-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px 8px;
  overflow-wrap: anywhere;
}

.trade-symbol {
  font-size: 15px;
  font-weight: 700;
}

.trade-meta, 

.trade-value small {
  color: var(--tv-text-secondary);
  font-size: 11px;
  font-weight: 400;
}

.trade-identity > .trade-meta {
  margin-top: 5px;
}

.position-badge {
  display: inline-block;
  width: fit-content;
  padding: 2px 8px;
  border-radius: 5px;
  color: var(--tv-text-secondary);
  background: var(--tv-surface);
  font-size: 11px;
  font-weight: 600;
}

.position-badge.long {
  color: var(--tv-up-color);
  background: color-mix(in srgb, var(--tv-up-color) 12%, transparent);
}

.position-badge.short {
  color: var(--tv-down-color);
  background: color-mix(in srgb, var(--tv-down-color) 12%, transparent);
}

.trade-value {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}



.trade-value small {
  display: block;
  margin-top: 3px;
  overflow-wrap: anywhere;
}

.pnl-values small {
  color: inherit;
}

.mobile-label {
  display: none;
}

.image-thumbnails {
  display: grid;
  width: min(100%, 224px);
  grid-template-columns: repeat(2, minmax(70px, 1fr));
  gap: 8px;
}

.image-thumbnail {
  display: grid;
  gap: 5px;
  width: 100%;
  padding: 3px 3px 5px;
  border: 1px solid var(--tv-border-color);
  border-radius: 7px;
  color: var(--tv-text-primary);
  background: var(--tv-bg-secondary);
  text-align: center;
  font-size: 11px;
}

button.image-thumbnail {
  cursor: zoom-in;
}

button.image-thumbnail:hover {
  border-color: var(--tv-accent);
  color: var(--tv-accent);
}

.image-thumbnail img, .thumbnail-placeholder {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 4px;
  background: var(--tv-bg-primary);
  object-fit: contain;
}

.thumbnail-empty {
  color: var(--tv-text-secondary);
}

.thumbnail-placeholder {
  display: grid;
  place-items: center;
  padding: 2px;
  font-size: 10px;
}

.row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 9px;
}

.row-actions button {
  min-height: 34px;
  color: var(--tv-accent);
  font-size: 12px;
}

.row-actions button:hover {
  text-decoration: underline;
}

.row-actions .delete-action {
  color: var(--tv-down-color);
}

.row-actions .details-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--tv-text-primary);
}

.details-chevron {
  width: 6px;
  height: 6px;
  border-right: 1px solid;
  border-bottom: 1px solid;
  transform: translateY(-2px) rotate(45deg);
}

.details-toggle[aria-expanded="true"] .details-chevron {
  transform: translateY(1px) rotate(225deg);
}

.trade-details td {
  background: var(--tv-bg-primary);
}

.details-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
  gap: 12px 16px;
  margin: 0;
  padding: 4px 0;
}

.details-grid dt {
  margin-bottom: 3px;
  color: var(--tv-text-secondary);
  font-size: 11px;
}

.details-grid dd {
  margin: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
}

.trade-note {
  grid-column: 1 / -1;
}

.empty-state {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 10px;
  min-height: 175px;
  padding: 16px;
  border-top: 1px solid var(--tv-border-color);
  color: var(--tv-text-secondary);
  text-align: center;
}

.journal-page button:focus-visible,
.journal-page input:focus-visible,
.journal-page select:focus-visible {
  outline: 2px solid var(--tv-accent);
  outline-offset: 2px;
}

.image-dialog {
  width: min(1120px, calc(100% - 32px));
  max-width: none;
  max-height: 92dvh;
  margin: auto;
  padding: 0;
  overflow: auto;
  border: 1px solid var(--tv-border-color);
  border-radius: 12px;
  color: var(--tv-text-primary);
  background: var(--tv-bg-secondary);
  box-shadow: 0 20px 70px #0009;
}

.image-dialog::backdrop {
  background: #05070dcc;
}

.image-dialog-content {
  padding: 14px;
}

.image-dialog-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.image-dialog-header h2 {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: 16px;
}

.image-close, .image-modes button {
  min-width: 40px;
  min-height: 40px;
  border: 1px solid var(--tv-border-color);
  border-radius: 6px;
  color: var(--tv-text-primary);
  background: var(--tv-surface);
}

.image-close {
  font-size: 23px;
  line-height: 1;
}

.image-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.image-modes button {
  padding: 0 12px;
}

.image-modes button[aria-pressed="true"] {
  border-color: var(--tv-accent);
  color: var(--tv-accent);
}

.image-frames {
  display: grid;
  gap: 10px;
}

.image-frames.comparing {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.image-frame {
  display: grid;
  grid-template-rows: auto 1fr;
  margin: 0;
  overflow: hidden;
  border: 1px solid var(--tv-border-color);
  border-radius: 7px;
  background: var(--tv-bg-primary);
}

.image-frame figcaption {
  padding: 6px 10px;
  border-bottom: 1px solid var(--tv-border-color);
  color: var(--tv-text-secondary);
  font-size: 12px;
}

.image-frame img {
  display: block;
  align-self: center;
  width: 100%;
  max-height: 67dvh;
  object-fit: contain;
}

.image-error {
  display: grid;
  place-items: center;
  min-height: 140px;
  margin: 0;
  padding: 10px;
  color: var(--tv-text-secondary);
  text-align: center;
}

.form-image img {
  width: 100%;
  height: 96px;
  border: 1px solid var(--tv-border-color);
  border-radius: 5px;
  background: var(--tv-bg-primary);
  object-fit: contain;
}

.condition-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  padding: 0 16px 16px;
}

.condition-card {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 14px;
}

.condition-card strong {
  font-size: 15px;
}

.condition-card b {
  direction: ltr;
  text-align: right;
}

.journal-modal {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: grid;
  place-items: center;
  padding: 18px;
  background: #05070dcc;
}

.trade-form {
  width: min(760px, 100%);
  max-height: 92vh;
  overflow: auto;
  padding: 20px;
  border: 1px solid var(--tv-border-color);
  border-radius: 9px;
  background: var(--tv-bg-secondary);
  box-shadow: 0 20px 70px #0009;
}

.form-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 18px;
}

.form-header h2 {
  margin: 0;
  font-size: 17px;
}

.close-form {
  color: var(--tv-text-secondary);
  font-size: 24px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.form-grid label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--tv-text-secondary);
  font-size: 11px;
}

.form-grid input, .form-grid select {
  width: 100%;
  min-width: 0;
}

.form-grid input[type="file"] {
  padding: 6px;
}

.wide-field {
  grid-column: 1 / -1;
}

.calculation-preview {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-top: 18px;
  padding: 13px;
  border: 1px solid var(--tv-border-color);
  border-radius: 6px;
  background: var(--tv-surface);
}

.calculation-preview div {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.calculation-preview span {
  color: var(--tv-text-secondary);
  font-size: 10px;
}

.calculation-preview strong {
  font-size: 12px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 18px;
}

@media (max-width: 1100px) {
  .journal-stats {
    grid-template-columns: repeat(3, minmax(130px, 1fr));
  }
}

@media (max-width: 820px) {
  .journal-table tbody {
    display: block;
  }

  .journal-table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .journal-table-scroll {
    overflow: visible;
  }

  .journal-table {
    width: 100%;
    min-width: 0;
    display: grid;
    gap: 8px;
    padding: 0 10px 10px;
  }

  .journal-table tbody {
    overflow: hidden;
    border: 1px solid var(--tv-border-color);
    border-radius: 7px;
  }

  .journal-table th, .journal-table td {
    padding: 0;
    border: 0;
  }

  .trade-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 14px;
    padding: 11px;
  }

  .trade-identity, .trade-reason, .trade-journal-note, .trade-pnl, .trade-images, .trade-actions {
    grid-column: 1 / -1;
  }

  .trade-priority {
    grid-column: 1 / -1;
    max-width: none;
  }

  .trade-pnl, .pnl-values {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
  }

  .pnl-values small {
    margin-top: 0;
  }

  .mobile-label {
    display: block;
    margin-bottom: 2px;
    color: var(--tv-text-secondary);
    font-size: 11px;
    font-weight: 400;
  }

  .image-thumbnails {
    width: min(100%, 280px);
  }

  .row-actions {
    gap: 12px;
  }

  .row-actions button {
    min-height: 40px;
  }

  .trade-details, .trade-details td {
    display: block;
  }

  .trade-details td {
    padding: 10px 11px;
    border-top: 1px solid var(--tv-border-color);
  }
}

@media (max-width: 700px) {
  .image-frames.comparing {
    grid-template-columns: minmax(0, 1fr);
  }
  .journal-header {
    align-items: flex-start;
    flex-direction: column;
    padding: 12px;
  }

  .journal-brand {
    gap: 10px;
  }

  .header-actions {
    width: 100%;
    flex-wrap: wrap;
  }

  .journal-content {
    padding: 10px;
  }

  .journal-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .condition-grid {
    grid-template-columns: 1fr;
  }

  .form-grid {
    grid-template-columns: 1fr;
  }

  .wide-field {
    grid-column: auto;
  }

  .calculation-preview {
    grid-template-columns: 1fr;
  }
}

/* Soft journal refresh */
.journal-page {
  background:
    radial-gradient(ellipse at 92% 0%, color-mix(in srgb, var(--tv-accent) 9%, transparent), transparent 34rem),
    var(--tv-bg-primary);
}

.journal-header {
  min-height: 84px;
  padding: 14px clamp(16px, 3vw, 36px);
  border-bottom-color: color-mix(in srgb, var(--tv-border-color) 72%, transparent);
  background: color-mix(in srgb, var(--tv-bg-secondary) 92%, transparent);
  box-shadow: 0 8px 28px #05070d22;
  backdrop-filter: blur(16px);
}

.journal-brand { gap: clamp(14px, 2vw, 26px); }
.journal-brand h1 { font-size: 22px; letter-spacing: -.03em; }
.journal-brand p, .panel-heading p, .form-header p { margin-top: 5px; line-height: 1.7; }

.back-button {
  min-height: 40px;
  padding: 0 14px;
  border: 1px solid var(--tv-border-color);
  border-radius: 999px;
  background: color-mix(in srgb, var(--tv-surface) 86%, transparent);
  transition: color .18s ease, border-color .18s ease, background .18s ease, transform .18s ease;
}
.back-button:hover {
  border-color: color-mix(in srgb, var(--tv-accent) 55%, var(--tv-border-color));
  background: var(--tv-selected);
  transform: translateY(-1px);
}

.header-actions { gap: 10px; }
.journal-button {
  min-height: 41px;
  padding: 0 16px;
  border-radius: 12px;
  font-weight: 600;
  transition: transform .18s ease, box-shadow .18s ease, border-color .18s ease, background .18s ease;
}
.journal-button.primary {
  border-color: color-mix(in srgb, #2962ff 75%, white 25%);
  background: linear-gradient(135deg, #3977ff, #2456dc);
  box-shadow: 0 7px 18px #2962ff35;
}
.journal-button.secondary {
  border-color: color-mix(in srgb, var(--tv-border-color) 82%, white 5%);
  background: color-mix(in srgb, var(--tv-surface) 92%, transparent);
}
.journal-button:hover:not(:disabled) {
  filter: none;
  transform: translateY(-1px);
  box-shadow: 0 8px 18px #05070d38;
}

.journal-content { padding: clamp(14px, 2.4vw, 30px); }
.journal-stats {
  gap: 13px;
  margin-bottom: 22px;
}
.stat-card, .journal-panel, .market-performance, .condition-card {
  border-color: color-mix(in srgb, var(--tv-border-color) 78%, white 4%);
  border-radius: 18px;
  background: linear-gradient(145deg, color-mix(in srgb, var(--tv-bg-secondary) 94%, white 3%), var(--tv-bg-secondary));
  box-shadow: 0 12px 32px #05070d26, inset 0 1px 0 #ffffff08;
}
.stat-card {
  position: relative;
  min-height: 126px;
  gap: 9px;
  padding: 17px 18px;
  overflow: hidden;
  transition: transform .2s ease, border-color .2s ease, box-shadow .2s ease;
}
.stat-card::before {
  position: absolute;
  top: 0;
  inset-inline-start: 18px;
  width: 34px;
  height: 3px;
  border-radius: 0 0 999px 999px;
  background: color-mix(in srgb, var(--tv-accent) 75%, transparent);
  content: '';
}
.stat-card:hover, .condition-card:hover {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--tv-accent) 38%, var(--tv-border-color));
  box-shadow: 0 16px 34px #05070d35, inset 0 1px 0 #ffffff0b;
}
.stat-card span, .condition-card span { font-size: 12px; }
.stat-card strong { font-size: clamp(20px, 2vw, 25px); letter-spacing: -.02em; }
.stat-card small, .condition-card small { font-size: 11px; }

.journal-panel, .market-performance {
  margin-bottom: 22px;
  border-radius: 20px;
}
.panel-heading { padding: 20px 22px 16px; }
.panel-heading h2 { font-size: 17px; letter-spacing: -.02em; }
.trade-count {
  padding: 7px 12px;
  border: 1px solid color-mix(in srgb, var(--tv-accent) 24%, var(--tv-border-color));
  border-radius: 999px;
  color: var(--tv-accent);
  background: color-mix(in srgb, var(--tv-accent) 9%, transparent);
  font-weight: 650;
}

.journal-filters {
  align-items: center;
  gap: 9px;
  padding: 0 22px 17px;
}
.journal-filters input, .journal-filters select, .journal-pagination select, .form-grid input, .form-grid select {
  min-height: 41px;
  padding-inline: 13px;
  border-color: color-mix(in srgb, var(--tv-border-color) 90%, white 4%);
  border-radius: 12px;
  transition: border-color .18s ease, box-shadow .18s ease, background .18s ease;
}
.journal-filters input, .journal-filters select { background: color-mix(in srgb, var(--tv-surface) 88%, transparent); }
.journal-filters input:focus, .journal-filters select:focus, .journal-pagination select:focus, .form-grid input:focus, .form-grid select:focus {
  border-color: color-mix(in srgb, var(--tv-accent) 75%, var(--tv-border-color));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--tv-accent) 15%, transparent);
}

.journal-table-scroll {
  margin: 0 14px;
  overflow: auto;
  border: 1px solid color-mix(in srgb, var(--tv-border-color) 86%, white 3%);
  border-radius: 16px;
  scrollbar-gutter: stable;
}
.journal-table {
  min-width: 1120px;
  border-collapse: separate;
  border-spacing: 0;
}
.journal-table th, .journal-table td {
  padding: 14px clamp(10px, 1vw, 17px);
  border-top: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--tv-border-color) 70%, transparent);
}
.journal-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  padding-block: 13px;
  border-bottom-color: var(--tv-border-color);
  background: #1b2130;
  color: var(--tv-text-secondary);
  white-space: nowrap;
}
.journal-table thead th:first-child { border-start-start-radius: 14px; }
.journal-table thead th:last-child { border-start-end-radius: 14px; }
.journal-table tbody:last-child tr:last-child > * { border-bottom: 0; }
.journal-table tbody { transition: background .16s ease; }
.journal-table tbody:hover { background: color-mix(in srgb, var(--tv-bg-hover) 55%, transparent); }
.journal-table .priority-column {
  color: #dce7ff !important;
  background: linear-gradient(180deg, #263752, #202b3e) !important;
}
.trade-priority {
  min-width: 175px;
  max-width: 260px;
  color: var(--tv-text-primary);
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.trade-priority > span:last-child {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.trade-identity { min-width: 135px; }
.trade-symbol { font-size: 15px; }
.trade-value { white-space: nowrap; }
.trade-pnl { font-size: 14px; }
.position-badge { padding: 4px 10px; border-radius: 999px; }
.image-thumbnail { padding: 5px; border-radius: 11px; }
.image-thumbnail img, .thumbnail-placeholder { border-radius: 8px; }
.row-actions { gap: 6px; }
.row-actions button {
  min-height: 35px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 10px;
  transition: background .16s ease, border-color .16s ease;
}
.row-actions button:hover {
  border-color: color-mix(in srgb, var(--tv-accent) 25%, transparent);
  background: color-mix(in srgb, var(--tv-accent) 10%, transparent);
  text-decoration: none;
}
.row-actions .delete-action:hover {
  border-color: color-mix(in srgb, var(--tv-down-color) 28%, transparent);
  background: color-mix(in srgb, var(--tv-down-color) 10%, transparent);
}
.trade-details td { background: #111722; }
.details-grid { gap: 14px; padding: 8px 4px; }
.details-grid > div {
  padding: 12px 14px;
  border: 1px solid var(--tv-border-color);
  border-radius: 13px;
  background: color-mix(in srgb, var(--tv-surface) 75%, transparent);
}
.details-grid .trade-note { border-color: color-mix(in srgb, var(--tv-accent) 28%, var(--tv-border-color)); }

.journal-pagination {
  padding: 16px 22px 18px;
  border-top-color: color-mix(in srgb, var(--tv-border-color) 65%, transparent);
}
.page-controls { gap: 9px; }
.page-controls .journal-button { min-height: 38px; }
.page-controls span { padding-inline: 2px; }
.page-range { font-size: 12px; }

.condition-grid { gap: 13px; padding: 0 20px 20px; }
.condition-card {
  min-height: 152px;
  gap: 10px;
  padding: 17px;
  transition: transform .2s ease, border-color .2s ease, box-shadow .2s ease;
}
.condition-card strong { font-size: 16px; }
.condition-card b { margin-top: auto; font-size: 16px; }

.trade-form {
  border-radius: 20px;
  padding: clamp(18px, 3vw, 28px);
  box-shadow: 0 28px 90px #0009;
}
.form-header { margin-bottom: 22px; }
.form-header h2 { font-size: 20px; }
.form-grid { gap: 15px; }
.form-grid label { gap: 8px; font-size: 12px; }
.form-grid input, .form-grid select { background: color-mix(in srgb, var(--tv-surface) 88%, transparent); }
.calculation-preview {
  gap: 12px;
  padding: 16px;
  border-radius: 15px;
  background: linear-gradient(145deg, color-mix(in srgb, var(--tv-accent) 8%, var(--tv-surface)), var(--tv-surface));
}
.calculation-preview div {
  min-height: 62px;
  justify-content: center;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--tv-border-color) 70%, transparent);
  border-radius: 12px;
}
.calculation-preview strong { line-height: 1.6; }
.image-dialog { border-radius: 20px; }
.image-dialog-content { padding: 20px; }
.image-frame { border-radius: 13px; }
.empty-state { min-height: 210px; }

@media (max-width: 1100px) {
  .journal-stats { gap: 10px; }
  .stat-card { min-height: 116px; padding: 15px; }
}

@media (max-width: 820px) {
  .journal-table-scroll {
    margin: 0 9px;
    overflow: visible;
    border: 0;
    border-radius: 0;
  }
  .journal-table { min-width: 0; gap: 11px; padding: 0 2px 12px; }
  .journal-table tbody {
    border-color: color-mix(in srgb, var(--tv-border-color) 80%, white 3%);
    border-radius: 16px;
    background: linear-gradient(145deg, #1a202d, #151a25);
    box-shadow: 0 8px 22px #05070d24;
  }
  .trade-row { gap: 12px 16px; padding: 15px; }
  .trade-priority { min-width: 0; line-height: 1.7; }
  .trade-priority > span:last-child { -webkit-line-clamp: 5; }
  .mobile-label { margin-bottom: 4px; font-weight: 600; }
  .journal-pagination { padding: 14px 16px; }
}

@media (max-width: 700px) {
  .journal-header { gap: 12px; padding: 13px 14px; }
  .journal-brand { width: 100%; justify-content: space-between; }
  .journal-brand h1 { font-size: 19px; }
  .journal-brand p { font-size: 11px; }
  .back-button { min-height: 38px; padding-inline: 12px; font-size: 11px; }
  .header-actions { gap: 7px; }
  .header-actions > * { flex: 1 1 auto; }
  .header-actions .journal-button { min-height: 40px; padding-inline: 11px; }
  .journal-content { padding: 12px; }
  .journal-stats { gap: 9px; margin-bottom: 14px; }
  .stat-card { min-height: 108px; gap: 7px; padding: 13px; border-radius: 15px; }
  .stat-card strong { font-size: 19px; }
  .stat-card small { line-height: 1.5; }
  .journal-panel, .market-performance { margin-bottom: 15px; border-radius: 17px; }
  .panel-heading { padding: 16px 16px 13px; }
  .panel-heading h2 { font-size: 15px; }
  .journal-filters { padding: 0 14px 14px; }
  .journal-filters input { width: 100%; }
  .journal-filters select { flex: 1 1 calc(50% - 6px); min-width: 0; }
  .page-size { justify-content: space-between; width: 100%; margin-inline-start: 0; }
  .condition-grid { gap: 10px; padding: 0 14px 14px; }
  .condition-card { min-height: 135px; border-radius: 15px; }
  .trade-form { border-radius: 18px; }
  .calculation-preview { gap: 8px; padding: 12px; }
}

@media (max-width: 420px) {
  .journal-brand { align-items: flex-start; flex-direction: column-reverse; }
  .back-button { align-self: flex-start; }
  .header-actions > * { flex-basis: calc(50% - 5px); }
  .header-actions .journal-button.primary { flex-basis: 100%; }
  .journal-stats { grid-template-columns: minmax(0, 1fr); }
  .stat-card { min-height: 94px; }
  .page-controls { width: 100%; justify-content: space-between; }
}
</style>
