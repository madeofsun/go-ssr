import type { Portfolio } from '../core/portfolio.go'

export function download(m: Portfolio) {
  const rows =
    m.page === 'Transactions'
      ? [
          ['Asset', 'Date', 'Action', 'Quantity', 'Price', 'Amount'],
          ...m.trades.map((t) => [t.symbol, t.date, t.action, t.units, t.price, t.total]),
        ]
      : [
          ['Asset', 'Name', 'Price', 'Quantity', 'Market value', 'Day change'],
          ...m.assets
            .filter(
              (a) =>
                (m.page === 'Watchlist' ? a.watched : a.units !== '0') &&
                (m.filter === 'All' || a.group === m.filter),
            )
            .map((a) => [a.symbol, a.name, a.price, a.units, a.value, a.change]),
        ]
  const csv = rows.map((row) => row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  link.download = 'verdant-' + m.page.toLowerCase() + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
