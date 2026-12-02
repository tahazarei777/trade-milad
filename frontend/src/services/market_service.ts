import axios from 'axios'

import type {CandleListResponse, SymbolsListResponse,} from '../types'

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


export async function fetchSymbols(
    exchange = 'lbank',
): Promise<SymbolsListResponse> {
    const {data} = await api.get<SymbolsListResponse>(
        '/market/symbols',
        {params: {exchange}},
    )

    return data
}

export async function fetchCandles(
    params: FetchCandlesParams,
    signal?: AbortSignal,
): Promise<CandleListResponse> {
    const {data} = await api.get<CandleListResponse>(
        '/market/candles',
        {params, signal},
    )

    return data
}

export async function fetchOlderCandles(
    params: FetchOlderCandlesParams,
    signal?: AbortSignal,
): Promise<CandleListResponse> {
    const {data} = await api.get<CandleListResponse>(
        '/market/candles/before',
        {params, signal},
    )

    return data
}
