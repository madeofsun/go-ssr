import { defineQuery } from '@vue-go/runtime/data'

export interface Position {
  symbol: string
  name: string
  group: string
  price: number
  units: number
  change: number
  watched: boolean
}
export interface Asset {
  symbol: string
  name: string
  group: string
  price: string
  units: string
  value: string
  change: string
  down: boolean
  spark: string
  watched: boolean
}
export interface Trade {
  id: string
  date: string
  action: string
  symbol: string
  units: string
  price: string
  total: string
}
export interface Segment {
  name: string
  share: string
  color: string
  value: string
}
export interface Trend {
  range: string
  path: string
  fill: string
  dates: string[]
  ticks: string[]
  gain: string
  percent: string
  period: string
  end: string
  samples: number[]
}
export interface Portfolio {
  positions: Position[]
  cash: number
  balance: string
  assets: Asset[]
  trades: Trade[]
  segments: Segment[]
  donut: string
  trend: Trend
  ranges: string[]
  page: string
  filter: string
  hidden: boolean
  drawer: boolean
  unread: boolean
}

export interface PortfolioQuery {
  page: string
  range: string
}

export interface SummaryQuery { page: string }
export interface TrendQuery { range: string }
export interface PortfolioSummary {
  positions: Position[]
  cash: number
  balance: string
  assets: Asset[]
  trades: Trade[]
  segments: Segment[]
  donut: string
  ranges: string[]
  page: string
  unread: boolean
}

export const loadSummary = defineQuery<SummaryQuery, PortfolioSummary>('/api/portfolio/summary')
export const loadTrend = defineQuery<TrendQuery, Trend>('/api/portfolio/trend')
export const loadPortfolio = defineQuery<PortfolioQuery, Portfolio>('/api/portfolio')

// Both SSR and browser navigation must receive a snapshot of the requested view.
export async function loadDashboard(params: PortfolioQuery): Promise<Portfolio | null> {
  const snapshot = await loadPortfolio(params)
  if (snapshot.page !== params.page || snapshot.trend.range !== params.range || snapshot.positions.length === 0) {
    return null
  }
  return snapshot
}
