import { useQueryCache } from '@pinia/colada'
import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { portfolioQueryOptions } from '../core/portfolio.go'

export default defineRouteMiddleware(async (to, from) => {
  // After mount the view keeps the last snapshot visible during navigation.
  if (from !== undefined) return true

  const cache = useQueryCache()
  const range = to.query.range ?? '6M'
  const query = portfolioQueryOptions({ page: to.name, range: range === '' ? '6M' : range })
  await cache.refresh(cache.ensure(query))
  return true
})
