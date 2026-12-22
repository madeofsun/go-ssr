// Prepare the demo service's read-only dataset. No HTML is pre-rendered.
import { mkdirSync, writeFileSync } from 'node:fs'
import { portfolio, ranges, trend } from '../../dashboard/src/utils/portfolioView.ts'
import { cash, history, initial } from '../src/fixture.mjs'

mkdirSync(new URL('../dist/', import.meta.url), { recursive: true })
const state = portfolio(initial, cash, history)
const total = initial.reduce((sum, asset) => sum + asset.price * asset.units, cash)
const trends = Object.fromEntries(ranges.map((range) => [range, trend(total, range)]))
writeFileSync(new URL('../dist/data.json', import.meta.url), JSON.stringify({ state, trends }))
