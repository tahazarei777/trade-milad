import axios from 'axios'

import type {
  CandleListResponse,
} from '../types'

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

export interface FetchCandlesParams {
  exchange: string
  symbol: string
  timeframe: string
  limit: number
}

/**
 * Fetch historical candles directly from LBank.
 * No database is used by this service.
 */
export async function fetchCandles(
  params: FetchCandlesParams,
): Promise<CandleListResponse> {
  const { data } = await api.get<CandleListResponse>(
    '/market/candles',
    { params },
  )

  return data
}