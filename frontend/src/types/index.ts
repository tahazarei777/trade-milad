export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
  is_closed: boolean
  reported_range?: { high: number; low: number }
}

/** Latest traded market price. timestamp is Unix milliseconds. */
export interface MarketPrice {
  exchange: string
  symbol: string
  price: number
  timestamp: number
}

export interface CandleListResponse {
  exchange: string
  symbol: string
  timeframe: string
  candles: Candle[]
}

export interface SyncRequest {
  exchange: string
  symbol: string
  timeframe: string
  max_candles: number
}

export interface SyncResponse {
  loaded: number
  last_candle_time: number | null
}

export interface SymbolsListResponse {
  exchange: string
  symbols: string[]
}

export type WorkspacePanel = 'watchlist' | 'book' | 'data'
