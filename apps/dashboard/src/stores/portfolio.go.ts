import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { loadDashboard, type Portfolio, type PortfolioQuery } from '../core/portfolio.go'

export const usePortfolioStore = defineStore('portfolio', () => {
  const model = ref<Portfolio>({
    positions: [], cash: 0, balance: '', assets: [], trades: [], segments: [], donut: '',
    selectedRange: '6M', trend: null, ranges: [], page: 'Overview', filter: 'All',
    compared: [], hidden: false, drawer: false, unread: false,
  })

  const heldCount = computed(() => model.value.assets.filter(item => item.units !== '0').length)
  const comparison = computed(() =>
    model.value.positions.filter(item => model.value.compared.includes(item.symbol)),
  )
  const visible = computed(() => {
    const current = model.value
    return current.assets.filter(item =>
      (current.page === 'Watchlist' ? item.watched : item.units !== '0') &&
      (current.filter === 'All' || item.group === current.filter),
    )
  })

  async function initialize(query: PortfolioQuery) {
    const next = await loadDashboard(query)
    if (!next) return false
    model.value = next
    return true
  }

  // Refreshes preserve choices made while the request was in flight.
  const applySnapshot = $clientOnly((data: Portfolio) => {
    const { page, filter, hidden, drawer, unread, compared } = model.value
    model.value = { ...data, page, filter, hidden, drawer, unread, compared }
  })

  const visit = $clientOnly((page: string, filter: string) => {
    Object.assign(model.value, { page, filter, drawer: false })
  })

  const togglePrivacy = $clientOnly(() => {
    model.value.hidden = !model.value.hidden
  })

  const compare = $clientOnly((symbol: string) => {
    const { compared } = model.value
    if (compared.includes(symbol)) model.value.compared = compared.filter(s => s !== symbol)
    else if (compared.length < 3) model.value.compared = [...compared, symbol]
  })

  const pruneComparisons = $clientOnly(() => {
    const { positions, compared } = model.value
    const listed = compared.filter(symbol => positions.some(p => p.symbol === symbol))
    if (listed.length === compared.length) return false
    model.value.compared = listed
    return true
  })

  return {
    model, heldCount, comparison, visible, initialize,
    applySnapshot, visit, togglePrivacy, compare, pruneComparisons,
  }
})
