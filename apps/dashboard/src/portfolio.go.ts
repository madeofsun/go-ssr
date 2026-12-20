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
