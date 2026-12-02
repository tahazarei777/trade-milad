import type { Candle, MarketPrice } from '../types'

export type MarketConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'

export interface MarketWebSocketParams {
  exchange: string
  symbol: string
  timeframe: string
}

export interface MarketConnectedMessage {
  type: 'connected'
  exchange: string
  symbol: string
  timeframe: string
}

export interface MarketReconnectingMessage {
  type: 'reconnecting'
}

export interface MarketCandleMessage {
  type: 'candle_update'
  data: Candle
}

export interface MarketPriceMessage {
  type: 'price_update'
  data: MarketPrice
}

export interface MarketErrorMessage {
  type: 'error'
  message: string
}

export type MarketWebSocketMessage =
  | MarketConnectedMessage
  | MarketReconnectingMessage
  | MarketCandleMessage
  | MarketPriceMessage
  | MarketErrorMessage

export interface MarketWebSocketHandlers {
  onStatus: (status: MarketConnectionStatus) => void
  onCandle: (candle: Candle) => void
  onPrice?: (price: MarketPrice) => void
  onError: (message: string) => void
}

export class MarketWebSocketClient {
  private socket: WebSocket | null = null
  private reconnectTimer: number | null = null
  private params: MarketWebSocketParams | null = null
  private handlers: MarketWebSocketHandlers | null = null
  private stopped = true
  private attempts = 0
  private readonly initialDelay = 1000
  private readonly maxDelay = 15000

  connect(params: MarketWebSocketParams, handlers: MarketWebSocketHandlers): void {
    this.stop()
    this.params = params
    this.handlers = handlers
    this.stopped = false
    this.attempts = 0
    this.open()
  }

  stop(): void {
    this.stopped = true
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    const socket = this.socket
    this.socket = null
    if (socket && socket.readyState < WebSocket.CLOSING) {
      socket.close(1000, 'Client stopped')
    }
    this.handlers?.onStatus('disconnected')
  }

  private buildUrl(): string {
    if (!this.params) throw new Error('WebSocket parameters are missing')
    const url = new URL('/ws/market', window.location.origin)
    url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('exchange', this.params.exchange)
    url.searchParams.set('symbol', this.params.symbol.replace('/', '_').toLowerCase())
    url.searchParams.set('timeframe', this.params.timeframe)
    return url.toString()
  }

  private open(): void {
    if (this.stopped) return
    try {
      const url = this.buildUrl()
      this.handlers?.onStatus(this.attempts === 0 ? 'connecting' : 'reconnecting')
      const socket = new WebSocket(url)
      this.socket = socket
      socket.onmessage = (event: MessageEvent) => {
        if (this.socket === socket) this.handleMessage(event.data)
      }
      socket.onclose = () => {
        if (this.socket !== socket) return
        this.socket = null
        if (!this.stopped) this.scheduleReconnect()
      }
      socket.onerror = () => {
        // onclose handles reconnection.
      }
    } catch (error) {
      this.handlers?.onError(error instanceof Error ? error.message : String(error))
      this.scheduleReconnect()
    }
  }

  private handleMessage(raw: unknown): void {
    let message: MarketWebSocketMessage
    try {
      message = JSON.parse(String(raw)) as MarketWebSocketMessage
    } catch {
      this.handlers?.onError('Invalid WebSocket JSON message')
      return
    }
    if (!message || typeof message !== 'object') return

    switch (message.type) {
      case 'connected':
        this.attempts = 0
        this.handlers?.onStatus('connected')
        break
      case 'reconnecting':
        this.handlers?.onStatus('reconnecting')
        break
      case 'candle_update':
        if (!this.isValidCandle(message.data)) {
          this.handlers?.onError('Invalid candle received from server')
          return
        }
        this.handlers?.onCandle(message.data)
        break
      case 'price_update':
        if (!this.isValidMarketPrice(message.data)) {
          this.handlers?.onError('Invalid live price received from server')
          return
        }
        this.handlers?.onPrice?.(message.data)
        break
      case 'error':
        this.handlers?.onError(message.message)
        break
      default:
        break
    }
  }

  private isValidCandle(candle: unknown): candle is Candle {
    if (!candle || typeof candle !== 'object') return false
    const value = candle as Record<string, unknown>
    for (const field of ['time', 'open', 'high', 'low', 'close', 'volume']) {
      if (typeof value[field] !== 'number' || !Number.isFinite(value[field])) return false
    }
    return (
      typeof value.is_closed === 'boolean' &&
      (value.time as number) > 0 &&
      (value.volume as number) >= 0
    )
  }

  private isValidMarketPrice(price: unknown): price is MarketPrice {
    if (!price || typeof price !== 'object') return false
    const value = price as Record<string, unknown>
    return (
      typeof value.exchange === 'string' &&
      typeof value.symbol === 'string' &&
      typeof value.price === 'number' &&
      Number.isFinite(value.price) &&
      value.price > 0 &&
      typeof value.timestamp === 'number' &&
      Number.isFinite(value.timestamp) &&
      value.timestamp > 0
    )
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer !== null) return
    this.handlers?.onStatus('reconnecting')
    this.attempts += 1
    const delay = Math.min(this.initialDelay * 2 ** (this.attempts - 1), this.maxDelay)
    const jitter = delay * 0.2 * Math.random()
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null
      this.open()
    }, delay + jitter)
  }
}
