import type { Asset, Portfolio, Trend, Trade, Position } from '../core/portfolio.go'

export const money = (amount: number) => amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' })

export const ranges = ['1W', '1M', '3M', '6M', '1Y', 'ALL']
const periods = ['past week', 'past month', 'past 3 months', 'past 6 months', 'past year', 'all time']
const growth = [0.0186, 0.0438, 0.0761, 0.1842, 0.2946, 0.6154]
const dates = [
  ['Jun 24', 'Jun 25', 'Jun 26', 'Jun 27', 'Jun 28', 'Jun 29', 'Jun 30'],
  ['Jun 1', 'Jun 6', 'Jun 11', 'Jun 16', 'Jun 21', 'Jun 26', 'Jun 30'],
  ['Apr 1', 'Apr 16', 'May 1', 'May 16', 'Jun 1', 'Jun 16', 'Jun 30'],
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
  ['Jul', 'Sep', 'Nov', 'Jan', 'Mar', 'May', 'Jun'],
  ['2020', '2021', '2022', '2023', '2024', '2025'],
]

// Deterministic demo history. Use the same data for the line, tooltip and summary.
const series = (seed: number, count: number) => {
  const anchors = [
    0, 0.08, 0.04, 0.22, 0.29, 0.16, 0.28, 0.24, 0.46, 0.54, 0.42, 0.49, 0.35, 0.32, 0.5, 0.61, 0.58, 0.68, 0.88, 0.79,
    0.69, 0.76, 0.9, 0.85, 1,
  ]

  // Use a seeded sequence to keep the sample chart stable across renders.
  const modulus = 2 ** 31 - 1
  const random = () => {
    seed = (seed * 16807) % modulus
    return seed / modulus - 0.5
  }

  return Array.from({ length: count }, (_, i) => {
    if (i === 0) return 0
    if (i === count - 1) return 1

    const x = (i / (count - 1)) * (anchors.length - 1)
    const n = Math.floor(x)
    const wave = anchors[n]! + (anchors[n + 1]! - anchors[n]!) * (x - n)
    return wave + random() * 0.1 + 0.055 * Math.sin(i * 0.35 + (seed % 3))
  })
}

const path = (points: number[], width: number, height: number) => {
  return points
    .map((point, index) => {
      const command = index === 0 ? 'M' : 'L'
      const x = (index * width) / (points.length - 1)
      const y = (1 - point) * height
      return `${command}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join('')
}

export const trend = (total: number, range: string): Trend => {
  const rangeIndex = ranges.indexOf(range)
  const rate = growth[rangeIndex]!
  const start = total / (1 + rate)
  const span = total - start
  const samples = series(153 + rangeIndex * 145, 109).map(x => start + span * x)

  const step = range === '6M' ? 7500 : Math.ceil((span * 1.25) / 4 / 250) * 250
  const low = range === '6M' ? 100000 : Math.floor((start - span * 0.1) / 250) * 250
  const line = path(
    samples.map(v => (v - low) / (4 * step)),
    640,
    200,
  )
  const ticks = Array.from({ length: 5 }, (_, k) => '$' + Number(((low + (4 - k) * step) / 1000).toFixed(2)) + 'k')

  return {
    range,
    end: 100 - ((total - low) / step) * 25 + '%',
    path: line,
    fill: line + 'L640 200H0Z',
    ticks,
    dates: dates[rangeIndex]!,
    gain: '+' + money(span),
    percent: '+' + (rate * 100).toFixed(2) + '%',
    period: periods[rangeIndex]!,
    samples,
  }
}

const allocationColors = {
  Stocks: '#119673',
  ETFs: '#8884eb',
  Crypto: '#f5b652',
  Cash: '#8cdacb',
}

const addMarketValue = (sum: number, position: Position) => sum + position.units * position.price

export const portfolio = (items: Position[], balance: number, trades: Trade[], range = '6M'): Portfolio => {
  const assets: Asset[] = items.map((item, i) => {
    const { symbol, name, group, price, units, change, watched } = item
    const samples = series(1243 + i * 2938, 32).map(
      (v, n) => (change < 0 ? 1 - v : v) * 0.66 + 0.17 + 0.115 * Math.sin(n * 0.64 + i * 3) + 0.04 * Math.sin(n * 2),
    )

    return {
      symbol,
      name,
      group,
      watched,
      price: money(price),
      units: String(units),
      value: money(units * price),
      change: (change < 0 ? '' : '+') + change.toFixed(2) + '%',
      down: change < 0,
      spark: path(samples, 106, 32),
    }
  })

  const total = items.reduce(addMarketValue, balance)
  let cursor = 0
  const stops: string[] = []
  const segments = Object.entries(allocationColors).map(([name, color]) => {
    const amount =
      name === 'Cash' ? balance : items.filter(position => position.group === name).reduce(addMarketValue, 0)
    const size = (amount / total) * 100

    if (size > 0) {
      const end = cursor + Math.max(0, size - 0.65)
      stops.push(`${color} ${cursor}% ${end}%`, `white 0 ${cursor + size}%`)
      cursor += size
    }

    return { name, color, share: size.toFixed(1) + '%', value: money(amount) }
  })

  return {
    positions: items,
    cash: balance,
    assets,
    balance: money(total),
    trades,
    segments,
    donut: 'conic-gradient(' + stops.join(',') + ')',
    selectedRange: range,
    trend: trend(total, range),
    ranges,
    page: 'Overview',
    filter: 'All',
    compared: [],
    hidden: false,
    drawer: false,
    unread: true,
  }
}
