import { cash, history, initial } from '../../portfolio-service/src/fixture.mjs'
import { portfolio } from '../src/utils/portfolioView.ts'

// Split the same exposure across more symbols so the chart scale stays comparable.
export const routeFixture = copies => {
  const positions = []
  const trades = []
  for (let index = 0; index < copies; index++) {
    const suffix = index === 0 ? '' : String(index)
    for (const asset of initial) {
      positions.push({ ...asset, symbol: asset.symbol + suffix, units: asset.units / copies })
    }
    for (const trade of history) {
      trades.push({ ...trade, id: trade.id + '-' + index, symbol: trade.symbol + suffix })
    }
  }

  return portfolio(positions, cash, trades)
}
