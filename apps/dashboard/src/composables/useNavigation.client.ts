import { watch, type Ref } from 'vue'
import type { Portfolio, PortfolioQuery } from '../core/portfolio.go'

export function useNavigation(model: Ref<Portfolio>, syncURL: boolean, load: (query: PortfolioQuery) => Promise<void>) {
  // While a range is loading, keep displaying the last successful chart.
  let range = model.value.selectedRange

  function reload() {
    return load({ page: model.value.page, range })
  }

  function writeURL(replace = false) {
    if (!syncURL) return
    const { page, filter, compared, hidden } = model.value
    const url = new URL(page === 'Overview' ? '/' : '/' + page.toLowerCase(), location.origin)
    if (range !== '6M') url.searchParams.set('range', range)
    if (filter !== 'All') url.searchParams.set('filter', filter)
    if (compared.length) url.searchParams.set('compare', compared.join(','))
    if (hidden) url.searchParams.set('hidden', '1')
    if (url.href === location.href) return
    if (replace) history.replaceState(null, '', url)
    else history.pushState(null, '', url)
  }

  function visit(page: string, filter = 'All') {
    Object.assign(model.value, { page, filter, drawer: false })
    writeURL()
    return reload()
  }

  function selectRange(next: string) {
    range = next
    writeURL()
    return reload()
  }

  function filterBy(group: string) {
    model.value.filter = group
    writeURL()
  }

  function togglePrivacy() {
    model.value.hidden = !model.value.hidden
    writeURL()
  }

  function compare(symbol: string) {
    const { compared } = model.value
    if (compared.includes(symbol)) model.value.compared = compared.filter(s => s !== symbol)
    else if (compared.length < 3) model.value.compared = [...compared, symbol]
    writeURL()
  }

  function clearComparison() {
    model.value.compared = []
    writeURL()
  }

  // A new summary or a history entry can refer to a retired symbol.
  function pruneComparisons() {
    const { positions, compared } = model.value
    const listed = compared.filter(symbol => positions.some(p => p.symbol === symbol))
    if (listed.length === compared.length) return
    model.value.compared = listed
    writeURL(true)
  }
  watch(() => model.value.positions, pruneComparisons)

  function restore() {
    const { pathname, searchParams } = new URL(location.href)
    const page = pathname === '/' ? 'Overview' : pathname.charAt(1).toUpperCase() + pathname.slice(2)
    const next = searchParams.get('range') ?? '6M'
    const reloadData = page !== model.value.page || next !== range
    range = model.value.ranges.includes(next) ? next : '6M'
    Object.assign(model.value, {
      page, drawer: false,
      compared: searchParams.get('compare')?.split(',') ?? [],
      filter: searchParams.get('filter') ?? 'All',
      hidden: searchParams.get('hidden') === '1',
    })
    pruneComparisons()
    if (reloadData) void reload()
  }

  return { visit, selectRange, filterBy, togglePrivacy, compare, clearComparison, restore, reload }
}
