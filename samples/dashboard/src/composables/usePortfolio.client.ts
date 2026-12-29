import { onScopeDispose, watch, type Ref } from 'vue'
import { useQuery, useQueryCache } from '@pinia/colada'
import { useRouter } from 'vue-router'
import { portfolioQueryOptions, trendQueryOptions } from '../core/portfolio.go'
import { selectedRange } from './useNavigation.client'
import { usePortfolioStore } from '../stores/portfolio.go'
import { usePluginServices } from '@go-ssr/platform-vue'
import type { BrowserContext } from '../../.go-ssr/application'
import type { Order } from '../core/portfolio.client'

export const usePortfolio = (navigationStatus: Readonly<Ref<string>>, refreshingChart: Ref<boolean>) => {
  const portfolio = usePortfolioStore()
  const { trades } = usePluginServices() as BrowserContext
  const cache = useQueryCache()
  const router = useRouter()
  const currentQuery = () => {
    const { name, query } = router.currentRoute.value
    return portfolioQueryOptions({ page: String(name), range: selectedRange(query) })
  }
  const { data } = useQuery(currentQuery)
  if (!data.value) throw new Error('Missing prefetched portfolio')

  // Only view choices travel through Pinia. Rebuild the editable copy once.
  portfolio.model = { ...portfolio.model, ...data.value }

  const applyEdits = () => {
    if (data.value) portfolio.applySnapshot(trades.apply({ ...portfolio.model, ...data.value }))
  }
  watch(data, applyEdits)

  const record = (order: Order) => {
    trades.record(order)
    applyEdits()
  }

  let cancelPending: (() => void) | undefined
  const cancelChart = () => {
    cancelPending?.()
    cancelPending = undefined
    refreshingChart.value = false
  }
  const stop = router.beforeEach((to, from) => {
    if (to.name !== from.name || selectedRange(to.query) !== selectedRange(from.query)) cancelChart()
  })
  onScopeDispose(() => {
    stop()
    cancelChart()
  })

  const retryChart = async () => {
    if (navigationStatus.value === 'loading' || refreshingChart.value || !data.value) return
    const entry = cache.ensure(trendQueryOptions(data.value.selectedRange))
    const cancel = () => cache.cancel(entry)
    cancelPending = cancel
    refreshingChart.value = true

    const result = await cache.fetch(entry).catch(() => undefined)
    if (cancelPending !== cancel) return
    cancelPending = undefined
    refreshingChart.value = false
    if (result?.status === 'success') {
      cache.setQueryData(currentQuery().key, { ...data.value, trend: result.data })
    }
  }

  return { record, retryChart }
}
