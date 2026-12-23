import type { Portfolio, Position, Trade } from './portfolio.go'
import { money, portfolio } from '../utils/portfolioView'

export type Side = 'Buy' | 'Sell'
export type Order = {
  symbol: string
  side: Side
  units: number
  price: number
  amount: number
}

export const quote = (position: Position, side: Side, units: number, cash: number) => {
  const { symbol, price } = position
  const amount = Math.round(units * price * 100) / 100

  let error = ''
  if (!Number.isFinite(units) || units <= 0 || amount < 0.01 || units !== Number(units.toFixed(6))) {
    error = 'Enter a positive quantity with up to 6 decimal places, worth at least $0.01.'
  } else if (side === 'Buy' && amount > cash) {
    error = 'Not enough cash for this purchase.'
  } else if (side === 'Sell' && units > position.units) {
    error = 'You cannot sell more than you hold.'
  }

  const order: Order | null = error ? null : { symbol, side, units, price, amount }
  return { amount, error, order }
}

// The sample service is read-only. Keep edits for this mount and apply them
// to the original service data exactly once, even after repeated refreshes.
export const createPortfolioEdits = () => {
  const watched = new Map<string, boolean>()
  const quantities = new Map<string, number>()
  const trades: Trade[] = []
  let cashDeltaCents = 0

  const toggle = (position: Position) => {
    watched.set(position.symbol, !position.watched)
  }

  const record = ({ symbol, side, units, price, amount }: Order) => {
    const sign = side === 'Buy' ? 1 : -1
    quantities.set(symbol, (quantities.get(symbol) ?? 0) + sign * units)
    cashDeltaCents -= sign * Math.round(amount * 100)
    trades.unshift({
      id: 'local-' + trades.length,
      date: 'Jun 30, 2025',
      symbol,
      action: side,
      units: String(units),
      price: money(price),
      total: money(amount),
    })
  }

  const apply = (snapshot: Portfolio): Portfolio => {
    if (!watched.size && !trades.length) return snapshot

    const positions = snapshot.positions.map(p => ({
      ...p,
      units: Number((p.units + (quantities.get(p.symbol) ?? 0)).toFixed(6)),
      watched: watched.get(p.symbol) ?? p.watched,
    }))

    if (!trades.length) {
      const assets = snapshot.assets.map(a => ({ ...a, watched: watched.get(a.symbol) ?? a.watched }))
      return { ...snapshot, positions, assets }
    }

    const cash = (Math.round(snapshot.cash * 100) + cashDeltaCents) / 100
    const result = portfolio(positions, cash, [...trades, ...snapshot.trades], snapshot.selectedRange)
    if (!snapshot.trend) result.trend = null
    return result
  }

  return { toggle, record, apply }
}
