import type { usePortfolioStore } from '../stores/portfolio.go'

const csvField = (value: string) => '"' + value.replaceAll('"', '""') + '"'

export const download = ({ model, visible }: ReturnType<typeof usePortfolioStore>) => {
  const rows =
    model.page === 'Transactions'
      ? [
          ['Asset', 'Date', 'Action', 'Quantity', 'Price', 'Amount'],
          ...model.trades.map(trade => [trade.symbol, trade.date, trade.action, trade.units, trade.price, trade.total]),
        ]
      : [
          ['Asset', 'Name', 'Price', 'Quantity', 'Market value', 'Day change'],
          ...visible.map(asset => [asset.symbol, asset.name, asset.price, asset.units, asset.value, asset.change]),
        ]

  const csv = rows.map(row => row.map(csvField).join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  link.download = 'verdant-' + model.page.toLowerCase() + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
