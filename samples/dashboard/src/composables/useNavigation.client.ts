import { createError } from '@go-ssr/runtime/errors'
import { storeToRefs } from 'pinia'
import { onScopeDispose, watch, type Ref } from 'vue'
import {
  isNavigationFailure,
  NavigationFailureType,
  useRouter,
  type LocationQuery,
  type RouteLocationRaw,
  type RouteRecordName,
} from 'vue-router'
import { usePortfolioStore } from '../stores/portfolio.go'
import type { Portfolio, PortfolioQuery } from '../core/portfolio.go'

const maxComparisons = 3

type Traversal = {
  path: string
  delta: number
}

type PushRetry = {
  path: string
  onSuccess?: () => void
}

type View = Partial<PortfolioQuery & Pick<Portfolio, 'filter' | 'hidden' | 'compared'>> & { replace?: boolean }

// Match the first-value semantics of Go and the shared route loader.
const first = (value: LocationQuery[string] | undefined) => {
  return Array.isArray(value) ? value[0] : value
}

// History changes can skip the loader entirely. Only initial links require
// every symbol to exist, as later snapshots can retire a selection.
const comparisonSymbols = (value: LocationQuery[string] | undefined, initial?: Portfolio) => {
  if (value === undefined) return []
  const symbols = typeof value === 'string' ? value.split(',', maxComparisons + 1) : []
  if (Array.isArray(value) || symbols.length > maxComparisons) {
    throw createError({ statusCode: 400, statusMessage: 'choose up to three assets' })
  }

  const unknown = initial && symbols.some(symbol => !initial.positions.some(item => item.symbol === symbol))
  if (!symbols.length || symbols.includes('') || new Set(symbols).size !== symbols.length || unknown) {
    throw createError({ statusCode: 400, statusMessage: 'unknown or duplicate asset' })
  }
  return symbols
}

export const selectedRange = (query: LocationQuery) => {
  return first(query.range) || '6M'
}

export const useNavigation = (status: Ref<string>, dialog: Ref<string>) => {
  const router = useRouter()
  const route = router.currentRoute
  const portfolio = usePortfolioStore()
  const { model } = storeToRefs(portfolio)

  let traversal: Traversal | undefined
  let failedVisit: Traversal | PushRetry | undefined
  const stopHistory = router.options.history.listen((path, _from, { delta }) => {
    if (!router.listening) return
    dialog.value = ''
    traversal = delta ? { path, delta } : undefined
  })
  const before = router.beforeEach((to, from) => {
    if (to.name !== from.name || selectedRange(to.query) !== selectedRange(from.query)) {
      status.value = 'loading'
    }
  })
  const after = router.afterEach((_to, _from, failure) => {
    if (isNavigationFailure(failure, NavigationFailureType.cancelled)) return
    status.value = ''
    traversal = undefined
    failedVisit = undefined
  })
  const onError = router.onError((_, to) => {
    failedVisit = traversal?.path === to.fullPath ? traversal : { path: to.fullPath }
    traversal = undefined
    status.value = 'failed'
  })
  onScopeDispose(() => {
    stopHistory()
    before()
    after()
    onError()
  })

  const push = async (target: RouteLocationRaw, onSuccess?: () => void) => {
    traversal = undefined
    // Close only dialogs already open when leaving. A new draft can start during loading.
    if (typeof target === 'string' || !target.replace) dialog.value = ''

    try {
      const failure = await router.push(target)
      if (failure && !isNavigationFailure(failure, NavigationFailureType.duplicated)) return false
    } catch (error) {
      if (!failedVisit) throw error
      if (onSuccess) failedVisit = { path: failedVisit.path, onSuccess }
      return false
    }

    onSuccess?.()
    return true
  }

  const reload = () => {
    if (!failedVisit) return
    const retry = failedVisit
    failedVisit = undefined

    // Vue Router rolls back a failed traversal. Pushing would erase the forward entries.
    if ('delta' in retry) {
      router.go(retry.delta)
    } else {
      void push(retry.path, retry.onSuccess)
    }
  }

  // Write only public view options. The route watcher below also handles
  // Back and Forward, so a cancelled navigation never changes the store.
  const navigate = (options: View, onSuccess?: () => void) => {
    const {
      page = model.value.page,
      filter = model.value.filter,
      hidden = model.value.hidden,
      compared = model.value.compared,
    } = options

    return push(
      {
        name: page as RouteRecordName,
        replace: options.replace ?? false,
        query: {
          // Removing an explicit default would invalidate the route loader.
          range: options.range === '6M' ? undefined : (options.range ?? route.value.query.range),
          filter: filter === 'All' ? undefined : filter,
          compare: compared.length ? compared.join(',') : undefined,
          hidden: hidden ? '1' : undefined,
        },
      },
      onSuccess,
    )
  }

  const visit = (page: string, filter = 'All', onSuccess?: () => void) => {
    model.value.drawer = false
    return navigate({ page, filter }, onSuccess)
  }

  const selectRange = (range: string) => {
    if (range === selectedRange(route.value.query)) return Promise.resolve(true)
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
    if (portfolio.pruneComparisons()) void navigate({ replace: true })
  }
  watch(() => model.value.positions, pruneComparisons)

  watch(
    route,
    (to, from) => {
      const { filter, hidden, compare } = to.query
      const symbols = comparisonSymbols(compare, from ? undefined : model.value)
      portfolio.visit(String(to.name), first(filter) || 'All', symbols, first(hidden) === '1')
      pruneComparisons()
    },
    { immediate: true },
  )

  return { visit, selectRange, filterBy, togglePrivacy, compare, clearComparison, reload }
}
