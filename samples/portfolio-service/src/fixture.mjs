// Fictional values for the June 30 demo. Prices are frozen, never fetched live.
const quotes = [
  ['AAPL', 'Apple Inc.', 'Stocks', 205.17, 128, 1.24, true],
  ['NVDA', 'NVIDIA Corp.', 'Stocks', 157.99, 120, 2.85, true],
  ['BTC', 'Bitcoin', 'Crypto', 107135.33, 0.145, -0.82, true],
  ['VOO', 'Vanguard S&P 500', 'ETFs', 568.61, 43, 0.64, false],
  ['TSLA', 'Tesla Inc.', 'Stocks', 317.66, 32, -1.32, false],
  ['ETH', 'Ethereum', 'Crypto', 2487.52, 2.5, 1.72, false],
  ['QQQ', 'Invesco QQQ', 'ETFs', 551.64, 21, 0.91, false],
  ['NFLX', 'Netflix Inc.', 'Stocks', 133.91, 24, 1.45, false],
  ['META', 'Meta Platforms', 'Stocks', 738.09, 0, -0.28, true],
]
export const initial = quotes.map(([symbol, name, group, price, units, change, watched]) => ({
  symbol,
  name,
  group,
  price,
  units: Number(units),
  change,
  watched: Boolean(watched),
}))
export const cash = 9345.75
export const history = [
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
