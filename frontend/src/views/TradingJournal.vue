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
            <h2>تاریخچه معاملات</h2>
            <p>تمام معاملات ثبت‌شده و جزئیات عملکرد آن‌ها</p>
          </div>
          <span class="trade-count">{{ filteredTrades.length }} معامله</span>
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
        </div>
        <div class="table-scroll">
          <table>
            <thead>
            <tr>
              <th>شماره</th>
              <th>تاریخ ورود</th>
              <th>نماد</th>
              <th>نوع پوزیشن</th>
              <th>تایم‌فریم</th>
              <th>دلیل ورود (ستاپ)</th>
              <th>قیمت ورود</th>
              <th>تعداد</th>
              <th>اهرم</th>
              <th>حد ضرر</th>
              <th>حد سود</th>
              <th>ریسک به ریوارد</th>
              <th>تاریخ خروج</th>
              <th>قیمت خروج</th>
              <th>کارمزد ($)</th>
              <th>سود/زیان ($)</th>
              <th>سرمایه واردشده ($)</th>
              <th>سود/زیان (%)</th>
              <th>نتیجه R</th>
              <th>اشتباه / نکته</th>
              <th>تجمعی ($)</th>
              <th>افت از اوج ($)</th>
              <th>عکس ورود</th>
              <th>عکس خروج</th>
              <th>شرایط بازار</th>
              <th>عملیات</th>
            </tr>
            </thead>
            <tbody>
            <tr v-if="loading">
              <td colspan="26" class="empty-state">
                در حال دریافت معاملات از سرور...
              </td>
            </tr>

            <tr v-else-if="!filteredTrades.length">
              <td colspan="26" class="empty-state">
                <strong>هنوز معامله‌ای ثبت نشده است.</strong>
                <span>برای شروع، اولین معامله را ثبت کن.</span>
                <button
                    class="journal-button primary"
                    type="button"
                    @click="openCreate"
                >
                  ثبت اولین معامله
                </button>
              </td>
            </tr>
            <tr v-for="trade in filteredTrades" :key="trade.id">
              <td>{{ trade.id }}</td>
              <td class="ltr">{{ trade.entryAt || '—' }}</td>
              <td class="symbol-cell">{{ trade.symbol }}</td>
              <td>{{ trade.position }}</td>
              <td>{{ trade.timeframe }}</td>
              <td class="text-cell">{{ trade.setup || '—' }}</td>
              <td class="ltr">{{ money(trade.entryPrice) }}</td>
              <td class="ltr">{{ trade.quantity }}</td>
              <td>{{ trade.leverage || '—' }}</td>
              <td class="ltr">{{ trade.stopLoss || '—' }}</td>
              <td class="ltr">{{ trade.takeProfit || '—' }}</td>
              <td class="ltr">{{ trade.rr ? trade.rr.toFixed(2) : '—' }}</td>
              <td class="ltr">{{ trade.exitAt || 'باز' }}</td>
              <td class="ltr">{{ trade.exitPrice || '—' }}</td>
              <td class="ltr">{{ money(trade.fees) }}</td>
              <td class="ltr" :class="trade.pnl > 0 ? 'positive' : trade.pnl < 0 ? 'negative' : ''">
                {{ trade.exitPrice ? money(trade.pnl) : '—' }}
              </td>
              <td class="ltr">{{ money(trade.capital) }}</td>
              <td class="ltr" :class="trade.pnlPercent > 0 ? 'positive' : trade.pnlPercent < 0 ? 'negative' : ''">
                {{ trade.exitPrice ? trade.pnlPercent.toFixed(2) + '%' : '—' }}
              </td>
              <td class="ltr">{{ trade.resultR || '—' }}</td>
              <td class="text-cell">{{ trade.mistake || '—' }}</td>
              <td class="ltr">{{ money(trade.cumulative) }}</td>
              <td class="ltr">{{ money(trade.drawdown) }}</td>
              <td>
                <a v-if="trade.entryImage" :href="trade.entryImage" target="_blank">مشاهده</a>
                <span v-else>—</span>
              </td>
              <td>
                <a v-if="trade.exitImage" :href="trade.exitImage" target="_blank">مشاهده</a>
                <span v-else>—</span>
              </td>
              <td>{{ trade.marketCondition || '—' }}</td>
              <td>
                <div class="row-actions">
                  <button type="button" title="ویرایش" @click="editTrade(trade)">ویرایش</button>
                  <button type="button" title="حذف" class="delete-action" @click="deleteTrade(trade.id)">حذف</button>
                </div>
              </td>
            </tr>
            <tr v-if="!filteredTrades.length">
              <td colspan="26" class="empty-state">
                <strong>هنوز معامله‌ای ثبت نشده است.</strong>
                <span>برای شروع، اولین معامله را ثبت کن.</span>
                <button class="journal-button primary" type="button" @click="openCreate">ثبت اولین معامله</button>
              </td>
            </tr>
            </tbody>
          </table>
        </div>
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
            <label>عکس ورود
              <input type="file" accept="image/*" @change="setImage($event, 'entryImage')">
            </label>
            <label>عکس خروج
              <input type="file" accept="image/*" @change="setImage($event, 'exitImage')">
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
import {computed, onMounted, reactive, ref} from 'vue'
import axios from 'axios'
import {useToast} from "../composables/useToast.ts";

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
const loading = ref(false)
const search = ref('')
const positionFilter = ref('')
const resultFilter = ref('')
const marketFilter = ref('')
const formOpen = ref(false)
const editingId = ref<number | null>(null)
const excelLoading = ref(false)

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

  return {
    ...trade,
    id,
    rr: risk > 0 ? reward / risk : 0,
    pnl,
    capital,
    pnlPercent: capital > 0 ? pnl / capital * 100 : 0,
    resultR: risk > 0 && trade.exitPrice ? pnl / risk : 0,
    cumulative,
    drawdown: Math.max(0, cumulative - Math.max(0, ...trades.value.map(item => item.cumulative), cumulative)),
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
  loading.value = true

  try {
    const response = await axios.get('/api/journal/trades', {
      params: {
        limit: 500,
        offset: 0,
      },
    })

    const backendTrades = response.data?.trades

    if (!Array.isArray(backendTrades)) {
      throw new Error('ساختار پاسخ سرور معتبر نیست.')
    }

    trades.value = backendTrades.map(mapBackendTrade)

    console.log('Journal trades loaded:', trades.value)

  } catch (error) {
    console.error('Failed to fetch journal trades:', error)

    const message = axios.isAxiosError(error)
        ? error.response?.data?.detail || 'دریافت معاملات از سرور ناموفق بود.'
        : error instanceof Error
            ? error.message
            : 'خطایی هنگام دریافت معاملات رخ داد.'

    show(String(message), 'error')

  } finally {
    loading.value = false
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
    const id = Math.max(0, ...trades.value.map(trade => trade.id)) + 1
    trades.value.push(calculate(data, id))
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
  recalculateSequence()

  show('معامله با موفقیت حذف شد.', 'success')
}

function setImage(event: Event, field: 'entryImage' | 'exitImage') {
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

.journal-filters input, .journal-filters select, .form-grid input, .form-grid select {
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

.file-notice {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 9px 16px;
  color: var(--tv-accent);
  background: #2962ff12;
  font-size: 11px;
}

.file-notice span {
  color: var(--tv-text-secondary);
}

.table-scroll {
  width: 100%;
  overflow: auto;
}

table {
  width: 100%;
  min-width: 2200px;
  border-collapse: collapse;
  white-space: nowrap;
}

th, td {
  padding: 10px 11px;
  border-top: 1px solid var(--tv-hairline);
  text-align: right;
  font-size: 11px;
}

th {
  position: sticky;
  top: 0;
  z-index: 1;
  color: var(--tv-text-secondary);
  background: #1b202c;
  font-weight: 500;
}

tbody tr:hover {
  background: var(--tv-bg-hover);
}

.ltr {
  direction: ltr;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.symbol-cell {
  color: var(--tv-accent);
  font-weight: 650;
  direction: ltr;
  text-align: right;
}

.text-cell {
  max-width: 190px;
  overflow: hidden;
  text-overflow: ellipsis;
}

td a {
  color: var(--tv-accent);
  text-decoration: none;
}

.row-actions {
  display: flex;
  gap: 9px;
}

.row-actions button {
  color: var(--tv-accent);
  font-size: 11px;
}

.row-actions .delete-action {
  color: var(--tv-down-color);
}

.empty-state {
  height: 190px;
  color: var(--tv-text-secondary);
  text-align: center;
}

.empty-state strong, .empty-state span {
  display: block;
  margin-bottom: 8px;
}

.empty-state .journal-button {
  margin-top: 7px;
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

@media (max-width: 700px) {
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
</style>
