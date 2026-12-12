
import axios from 'axios'

export interface JournalTradeDto {
  id: number
  updatedAt: string
  tradeNumber: number | null
  entryAt: string
  symbol: string
  position: string
  timeframe: string
  setup: string
  entryPrice: string | null
  quantity: string | null
  leverage: string | null
  stopLoss: string | null
  takeProfit: string | null
  rr: string | null
  exitAt: string
  exitPrice: string | null
  fees: string | null
  pnl: string | null
  capital: string | null
  pnlPercent: string | null
  resultR: string | null
  mistake: string
  cumulative: string | null
  drawdown: string | null
  entryImage: string
  exitImage: string
  marketCondition: string
}

export interface JournalEntry {
  entryAt: string
  symbol: string
  position: string
  timeframe: string
  setup: string
  entryPrice: number
  quantity: number
  leverage: number
  stopLoss: number
  takeProfit: number
  exitAt: string
  exitPrice: number
  fees: number
  mistake: string
  marketCondition: string
  entryImage?: string
  exitImage?: string
}

type TradeRevision = Pick<JournalTradeDto, 'id' | 'updatedAt'>

export interface JournalImportResult {
  success: boolean
  message: string
  batchId: number
  fileName: string
  totalRows: number
  importedRows: number
  rejectedRows: number
  missingColumns: string[]
  rowErrors: Array<{
    row: number
    errors: string[]
  }>
  initialCapitalUsd: string | null
  screenshotDirectory: string
  screenshotExtension: string
}

export interface JournalTradesResponse {
  total: number
  limit: number
  offset: number
  trades: JournalTradeDto[]
}

const journalApi = axios.create({
  baseURL: '/api/journal',
})

export async function importJournalExcel(
  file: File,
): Promise<JournalImportResult> {
  const formData = new FormData()
  formData.append('file', file)

  const response = await journalApi.post<JournalImportResult>(
    '/import',
    formData,
  )
  if (response.data?.success !== true) throw new Error('ذخیره فایل در ژورنال تأیید نشد.')
  return response.data
}

export async function getJournalTrades(
  params = {limit: 5000, offset: 0},
  signal?: AbortSignal,
): Promise<JournalTradesResponse> {
  const response = await journalApi.get<JournalTradesResponse>(
    '/trades',
    {params, signal},
  )

  return response.data
}

export function saveJournalTrade(entry: JournalEntry): Promise<JournalTradeDto>
export function saveJournalTrade(entry: Partial<JournalEntry>, previous: TradeRevision): Promise<JournalTradeDto>
export async function saveJournalTrade(entry: Partial<JournalEntry>, previous?: TradeRevision): Promise<JournalTradeDto> {
  const response = previous
    ? await journalApi.patch<JournalTradeDto>('/trades/' + previous.id, { ...entry, updatedAt: previous.updatedAt })
    : await journalApi.post<JournalTradeDto>('/trades', entry)
  const saved = response.data
  if (!Number.isInteger(saved?.id) || saved.id <= 0 || typeof saved.updatedAt !== 'string' || !saved.updatedAt) {
    throw new Error('ذخیره معامله تأیید نشد.')
  }
  return saved
}

export async function deleteJournalTrades(trades: TradeRevision[]): Promise<void> {
  const response = await journalApi.delete<{ deleted: number }>('/trades', {
    data: trades.map(({ id, updatedAt }) => ({ id, updatedAt })),
  })
  if (response.data?.deleted !== trades.length) throw new Error('حذف معاملات تأیید نشد.')
}
