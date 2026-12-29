import { defineQueryOptions } from '@pinia/colada'
import { defineMutation, defineQuery } from '@go-ssr/runtime/data'
import { Routine } from '@go-ssr/runtime/async'

export type Position = {
  symbol: string
  name: string
  group: string
  price: number
  units: number
  change: number
  watched: boolean
}

export type Asset = {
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

export type Trade = {
  id: string
  date: string
  action: string
  symbol: string
  units: string
  price: string
  total: string
}

export type Segment = {
  name: string
  share: string
  color: string
  value: string
}

export type Trend = {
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

export type Portfolio = {
  positions: Position[]
  cash: number
  balance: string
  assets: Asset[]
  trades: Trade[]
  segments: Segment[]
  donut: string
  selectedRange: string
  trend: Trend | null
  ranges: string[]
  page: string
  filter: string
  compared: string[]
  hidden: boolean
  drawer: boolean
  unread: boolean
}

export type PortfolioSnapshot = {
  positions: Position[]
  cash: number
  balance: string
  assets: Asset[]
  trades: Trade[]
  segments: Segment[]
  donut: string
  selectedRange: string
  trend: Trend | null
  ranges: string[]
  page: string
  unread: boolean
}

export type PortfolioQuery = {
  page: string
  range: string
}

export type SummaryQuery = {
  page: string
}

export type TrendQuery = {
  range: string
}

export type WatchlistUpdate = {
  symbol: string
  watched: boolean
}

export type PortfolioSummary = {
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
export const updateWatchlist = defineMutation<WatchlistUpdate, WatchlistUpdate>('/api/portfolio/watchlist')

const requiredSummary = async (page: string) => {
  return await Routine.withTimeout(2000, async () => await loadSummary({ page }))
}

const fetchTrend = async (range: string): Promise<Trend | null> => {
  const trend = await Routine.withTimeout(500, async () => await loadTrend({ range }))
  if (trend.range !== range || trend.samples.length === 0 || trend.path === '') return null
  return trend
}

// Recover outside the child deadline. A cancelled navigation or failed
// sibling still owns this task and must stop it.
export const loadPerformance = async (range: string): Promise<Trend | null> => {
  const chart = await Routine.result(fetchTrend(range))
  return chart.ok ? chart.value : null
}

const snapshot = async (
  summary: PortfolioSummary,
  params: PortfolioQuery,
  trend: Trend | null,
): Promise<PortfolioSnapshot> => {
  if (
    summary.page !== params.page ||
    summary.positions.length === 0 ||
    summary.assets.length !== summary.positions.length
  ) {
    throw Error('Invalid portfolio snapshot')
  }

  return { ...summary, selectedRange: params.range, trend }
}

export const loadDashboard = async (params: PortfolioQuery): Promise<PortfolioSnapshot> => {
  if (params.page !== 'Overview') {
    const data = await requiredSummary(params.page)
    return await snapshot(data, params, null)
  }

  // The page owns the required deadline, so it remains distinguishable
  // from a task failure after the group joins.
  return await Routine.withTimeout(2000, async () => {
    const { summary, chart } = await Routine.parallel({
      summary: async () => await loadSummary({ page: params.page }),
      chart: () => Routine.result(fetchTrend(params.range)),
    })
    return await snapshot(summary, params, chart.ok ? chart.value : null)
  })
}

export const portfolioQueryOptions = defineQueryOptions((params: PortfolioQuery) => ({
  key: ['portfolio', params.page, params.range],
  query: () => loadDashboard(params),
  staleTime: 30000,
}))

export const trendQueryOptions = defineQueryOptions((range: string) => ({
  key: ['trend', range],
  query: () => loadPerformance(range),
  staleTime: 30000,
}))

// Benchmark baseline. Reuse both queries, their deadlines and the same
// snapshot logic so that only the scheduling changes on Overview.
export const loadDashboardSequential = async (params: PortfolioQuery): Promise<PortfolioSnapshot> => {
  if (params.page !== 'Overview') return await loadDashboard(params)

  return await Routine.withTimeout(2000, async () => {
    const summary = await loadSummary({ page: params.page })
    const chart = await Routine.result(fetchTrend(params.range))
    return await snapshot(summary, params, chart.ok ? chart.value : null)
  })
}

// Keep the full chart out of the comparison hydration payload.
export const loadPeriodPercent = async (range: string): Promise<string> => {
  const trend = await fetchTrend(range)
  if (!trend || trend.percent === '') throw Error('Missing performance')
  return trend.percent
}
