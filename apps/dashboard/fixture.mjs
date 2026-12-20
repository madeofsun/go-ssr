// Build data only. The Go server compiles the template separately and
// renders a fresh component tree for each request.
import { writeFileSync } from 'node:fs'
import { cash, history, initial, portfolio, ranges, trend } from './src/data.ts'
const state = portfolio(initial, cash, history)
const total = initial.reduce((sum, asset) => sum + asset.price * asset.units, cash)
const trends = Object.fromEntries(ranges.map((range) => [range, trend(total, range)]))
writeFileSync(new URL('./dist/data.json', import.meta.url), JSON.stringify({ state, trends }))
