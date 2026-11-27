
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

export interface FetchOlderCandlesParams
  extends FetchCandlesParams {
  before: number
}

/**
 * Fetch the latest historical candles.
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

/**
 * Fetch candles strictly older than the given timestamp.
 */
export async function fetchOlderCandles(
  params: FetchOlderCandlesParams,
): Promise<CandleListResponse> {
  const { data } = await api.get<CandleListResponse>(
    '/market/candles/before',
    { params },
  )

  return data
}
