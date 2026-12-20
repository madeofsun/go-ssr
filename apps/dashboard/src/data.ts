import type { Asset, Portfolio, Trend, Trade } from './portfolio.go'

// Fictional values for the June 30 demo. Prices are frozen, never fetched live.
export const quotes = [
  ['AAPL', 'Apple Inc.', 'Stocks', 205.17, 128, 1.24, true],
  ['NVDA', 'NVIDIA Corp.', 'Stocks', 157.99, 120, 2.85, true],
  ['BTC', 'Bitcoin', 'Crypto', 107135.33, 0.145, -0.82, true],
  ['VOO', 'Vanguard S&P 500', 'ETFs', 568.61, 43, 0.64, false],
  ['TSLA', 'Tesla Inc.', 'Stocks', 317.66, 32, -1.32, false],
  ['ETH', 'Ethereum', 'Crypto', 2487.52, 2.5, 1.72, false],
  ['QQQ', 'Invesco QQQ', 'ETFs', 551.64, 21, 0.91, false],
  ['NFLX', 'Netflix Inc.', 'Stocks', 133.91, 24, 1.45, false],
  ['META', 'Meta Platforms', 'Stocks', 738.09, 0, -0.28, true],
] as const
export const initial = quotes.map(([symbol, name, group, price, units, change, watched]) => ({
  symbol,
  name,
  group,
  price,
  units: Number(units),
  change,
  watched: Boolean(watched),
}))
export type Position = (typeof initial)[number]
export const cash = 9345.75
export const money = (amount: number) =>
  amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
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
function series(seed: number, count: number) {
  const anchors = [
    0, 0.08, 0.04, 0.22, 0.29, 0.16, 0.28, 0.24, 0.46, 0.54, 0.42, 0.49, 0.35, 0.32, 0.5, 0.61, 0.58, 0.68,
    0.88, 0.79, 0.69, 0.76, 0.9, 0.85, 1,
  ]
  function random() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647 - 0.5
  }
  return Array.from({ length: count }, (_, i) => {
    if (i === 0 || i === count - 1) return i ? 1 : 0
    const x = (i / (count - 1)) * (anchors.length - 1)
    const n = Math.floor(x)
    const wave = anchors[n]! + (anchors[n + 1]! - anchors[n]!) * (x - n)
    return wave + random() * 0.1 + 0.055 * Math.sin(i * 0.35 + (seed % 3))
  })
}
function path(points: number[], width: number, height: number) {
  return points
    .map(
      (p, i) =>
        (i ? 'L' : 'M') +
        ((i * width) / (points.length - 1)).toFixed(1) +
        ' ' +
        ((1 - p) * height).toFixed(1),
    )
    .join('')
}
export function trend(total: number, range: string): Trend {
  const i = ranges.indexOf(range)
  const rate = growth[i]!
  const start = total / (1 + rate)
  const span = total - start
  const samples = series(153 + i * 145, 109).map((x) => start + span * x)
  const step = range === '6M' ? 7500 : Math.ceil((span * 1.25) / 4 / 250) * 250
  const low = range === '6M' ? 100000 : Math.floor((start - span * 0.1) / 250) * 250
  const line = path(
    samples.map((v) => (v - low) / (4 * step)),
    640,
    200,
  )
  const ticks = Array.from(
    { length: 5 },
    (_, k) => '$' + Number(((low + (4 - k) * step) / 1000).toFixed(2)) + 'k',
  )
  return {
    range,
    end: 100 - ((total - low) / step) * 25 + '%',
    path: line,
    fill: line + 'L640 200H0Z',
    ticks,
    dates: dates[i]!,
    gain: '+' + money(span),
    percent: '+' + (rate * 100).toFixed(2) + '%',
    period: periods[i]!,
    samples,
  }
}
const colors = ['#119673', '#8884eb', '#f5b652', '#8cdacb']
export function portfolio(items: Position[], balance: number, trades: Trade[], range = '6M'): Portfolio {
  const assets: Asset[] = items.map((item, i) => {
    const { symbol, name, group, price, units, change, watched } = item
    const samples = series(1243 + i * 2938, 32).map(
      (v, n) =>
        (change < 0 ? 1 - v : v) * 0.66 + 0.17 + 0.115 * Math.sin(n * 0.64 + i * 3) + 0.04 * Math.sin(n * 2),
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
  const total = items.reduce((sum, p) => sum + p.units * p.price, balance)
  let cursor = 0
  const stops: string[] = []
  const segments = ['Stocks', 'ETFs', 'Crypto', 'Cash'].map((name, i) => {
    const amount =
      i === 3 ? balance : items.filter((p) => p.group === name).reduce((s, p) => s + p.units * p.price, 0)
    const size = (amount / total) * 100
    const color = colors[i]!
    if (size > 0) {
      stops.push(
        color + ' ' + cursor + '% ' + (cursor + Math.max(0, size - 0.65)) + '%',
        'white 0 ' + (cursor + size) + '%',
      )
      cursor += size
    }
    return { name, color, share: size.toFixed(1) + '%', value: money(amount) }
  })
  return {
    assets,
    balance: money(total),
    trades,
    segments,
    donut: 'conic-gradient(' + stops.join(',') + ')',
    trend: trend(total, range),
    ranges,
    page: 'Overview',
    filter: 'All',
    hidden: false,
    drawer: false,
    unread: true,
  }
}
export const history: Trade[] = [
  {
    id: '3',
    symbol: 'NVDA',
    date: 'Jun 30, 2025',
    action: 'Buy',
    units: '10',
    price: '$157.99',
    total: '$1,579.90',
  },
  {
    id: '2',
    symbol: 'AAPL',
    date: 'Jun 26, 2025',
    action: 'Buy',
    units: '8',
    price: '$201.00',
    total: '$1,608.00',
  },
  {
    id: '1',
    symbol: 'BTC',
    date: 'Jun 19, 2025',
    action: 'Sell',
    units: '0.01',
    price: '$105,100.00',
    total: '$1,051.00',
  },
]
