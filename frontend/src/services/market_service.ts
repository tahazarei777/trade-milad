import axios from 'axios'

import type {
  CandleListResponse,
  SyncRequest,
  SyncResponse,
} from '../types'

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

export interface FetchCandlesParams {
  exchange?: string
  symbol: string
  timeframe: string
  limit: number
}

export async function fetchCandles(
  params: FetchCandlesParams,
): Promise<CandleListResponse> {
  const { data } = await api.get<CandleListResponse>('/market/candles', {
    params,
  })
  return data
}

export async function fetchLiveCandles(
  params: FetchCandlesParams,
): Promise<CandleListResponse> {
  const { data } = await api.get<CandleListResponse>('/market/candles/live', {
    params,
  })
  return data
}

export async function syncCandles(
  payload: SyncRequest,
): Promise<SyncResponse> {
  const { data } = await api.post<SyncResponse>('/market/sync', payload)
  return data
}