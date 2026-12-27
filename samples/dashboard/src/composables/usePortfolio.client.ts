import { onScopeDispose, shallowRef, watch, type Ref } from 'vue'
import { useQuery, useQueryCache, type UseQueryEntry } from '@pinia/colada'
import { useRouter } from 'vue-router'
import { portfolioQueryOptions, trendQueryOptions, type PortfolioQuery } from '../core/portfolio.go'
import { selectedRange } from './useNavigation.client'
import { usePortfolioStore } from '../stores/portfolio.go'
import { createPortfolioEdits, type Order } from '../core/portfolio.client'

export const usePortfolio = (status: Ref<string>) => {
  const portfolio = usePortfolioStore()
  const edits = createPortfolioEdits()
  const cache = useQueryCache()
  const route = useRouter().currentRoute.value
  const displayed = shallowRef({ page: String(route.name), range: selectedRange(route.query) })
  const { data } = useQuery(() => portfolioQueryOptions(displayed.value))
  if (!data.value) throw new Error('Missing prefetched portfolio')

  // Only view choices travel through Pinia. Rebuild the editable copy once.
  portfolio.model = { ...portfolio.model, ...data.value }

  const applyEdits = () => {
    if (data.value) portfolio.applySnapshot(edits.apply({ ...portfolio.model, ...data.value }))
  }

  watch(data, applyEdits, { flush: 'sync' })

  const record = (order: Order) => {
    edits.record(order)
    applyEdits()
  }

  let cancelPending: (() => void) | undefined
  onScopeDispose(() => {
    cancelPending?.()
    cancelPending = undefined
  })

  const refresh = async <T>(kind: 'chart' | 'loading', entry: UseQueryEntry<T>, apply: (value: T) => void) => {
    cancelPending?.()
    const cancel = () => cache.cancel(entry)
    cancelPending = cancel
    status.value = kind

    // Navigation and explicit retries always request fresh service data.
    const result = await cache.fetch(entry).catch(() => undefined)
    if (cancelPending !== cancel) return
    cancelPending = undefined
    if (result?.status !== 'success') {
      status.value = 'failed'
      return
    }

    status.value = ''
    apply(result.data)
  }

  const reload = (query: PortfolioQuery) => {
    return refresh('loading', cache.ensure(portfolioQueryOptions(query)), () => {
      displayed.value = query
    })
  }

  const retryChart = () => {
    if (status.value || !data.value) return
    const snapshot = data.value
    const range = snapshot.selectedRange
    const chart = cache.ensure(trendQueryOptions(range))
    return refresh('chart', chart, trend => {
      cache.setQueryData(portfolioQueryOptions(displayed.value).key, { ...snapshot, trend })
    })
  }

  return { reload, retryChart, record }
}
