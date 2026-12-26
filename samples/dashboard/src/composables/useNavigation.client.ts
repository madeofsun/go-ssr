import { storeToRefs } from 'pinia'
import { watch } from 'vue'
import { useRouter, type LocationQuery, type RouteRecordName } from 'vue-router'
import { usePortfolioStore } from '../stores/portfolio.go'
import type { Portfolio, PortfolioQuery } from '../core/portfolio.go'

const maxComparisons = 3

type View = Partial<PortfolioQuery & Pick<Portfolio, 'filter' | 'hidden' | 'compared'>>

// Match the first-value semantics of Go and shared middleware.
const first = (value: LocationQuery[string] | undefined) => {
  return Array.isArray(value) ? value[0] : value
}

export const selectedRange = (query: LocationQuery) => {
  return first(query.range) || '6M'
}

export const useNavigation = (load: (query: PortfolioQuery) => Promise<void>) => {
  const router = useRouter()
  const route = router.currentRoute
  const portfolio = usePortfolioStore()
  const { model } = storeToRefs(portfolio)

  const reload = () => {
    return load({ page: model.value.page, range: selectedRange(route.value.query) })
  }

  // Write only public view options. The route watcher below also handles
  // Back and Forward, so a cancelled navigation never changes the store.
  const navigate = (options: View, replace = false) => {
    const {
      page = model.value.page,
      filter = model.value.filter,
      hidden = model.value.hidden,
      compared = model.value.compared,
    } = options
    const period = options.range ?? selectedRange(route.value.query)

    return router.push({
      name: page as RouteRecordName,
      replace,
      query: {
        range: period === '6M' ? undefined : period,
        filter: filter === 'All' ? undefined : filter,
        compare: compared.length ? compared.join(',') : undefined,
        hidden: hidden ? '1' : undefined,
      },
    })
  }

  const visit = (page: string, filter = 'All') => {
    model.value.drawer = false
    return navigate({ page, filter })
  }

  const selectRange = (range: string) => {
    return navigate({ range })
  }

  const filterBy = (filter: string) => {
    return navigate({ filter })
  }

  const togglePrivacy = () => {
    return navigate({ hidden: !model.value.hidden })
  }

  const compare = (symbol: string) => {
    const { compared } = model.value
    if (compared.includes(symbol)) {
      void navigate({ compared: compared.filter(current => current !== symbol) })
    } else if (compared.length < maxComparisons) {
      void navigate({ compared: [...compared, symbol] })
    }
  }

  const clearComparison = () => {
    return navigate({ compared: [] })
  }

  // A new summary or a history entry can refer to a retired symbol.
  const pruneComparisons = () => {
    if (portfolio.pruneComparisons()) void navigate({}, true)
  }
  watch(() => model.value.positions, pruneComparisons)

  watch(
    route,
    (to, from) => {
      const { filter, hidden, compare } = to.query
      const symbols = first(compare)?.split(',') ?? []
      portfolio.visit(String(to.name), first(filter) || 'All', symbols, first(hidden) === '1')
      pruneComparisons()

      // Keep the previous successful snapshot visible while a request is pending.
      const dataChanged = from && (from.name !== to.name || selectedRange(from.query) !== selectedRange(to.query))
      if (dataChanged) void reload()
    },
    { flush: 'sync', immediate: true },
  )

  return { route, visit, selectRange, filterBy, togglePrivacy, compare, clearComparison, reload }
}
