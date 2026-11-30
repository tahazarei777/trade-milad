const coins: Record<string, [string, string, string]> = {
  BTC: ['Bitcoin', '#f7931a', '₿'],
  ETH: ['Ethereum', '#647cce', 'Ξ'],
  SOL: ['Solana', '#5251a6', '≋'],
  BNB: ['BNB', '#c79818', '◇'],
  XRP: ['XRP', '#444b5c', 'X'],
  DOGE: ['Dogecoin', '#a98643', 'Ð'],
  ADA: ['Cardano', '#2968b2', 'A'],
  LTC: ['Litecoin', '#447aca', 'Ł'],
  USDT: ['Tether', '#268a73', '₮'],
  USDC: ['USD Coin', '#2775ca', '$'],
}

export function assetInfo(ticker: string) {
  const [name, color, glyph] = coins[ticker] ?? [ticker, '#516277', ticker.slice(0, 2)]
  return { name, color, glyph }
}

const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const smallPrice = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 })
const volume = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' })

export function formatPrice(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return Math.abs(value) >= 1 ? price.format(value) : smallPrice.format(value)
}

export function formatVolume(value: number | undefined): string {
  return value == null || !Number.isFinite(value) ? '—' : volume.format(value)
}

export function formatChange(value: number | null): string {
  return value == null || !Number.isFinite(value) ? '—' : percent.format(value) + '%'
}

export function changeSince(open: number | undefined, last: number | null | undefined): number | null {
  return open && last != null ? (last / open - 1) * 100 : null
}

export function formatDelta(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return (value > 0 ? '+' : '') + formatPrice(value)
}
