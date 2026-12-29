import { useQueryCache } from '@pinia/colada'
import { defineLoader } from '@go-ssr/runtime/router'
import { portfolioQueryOptions } from '../core/portfolio.go'

export default defineLoader(async to => {
  const cache = useQueryCache()
  const range = to.query.range ?? '6M'
  const query = portfolioQueryOptions({ page: to.name, range: range === '' ? '6M' : range })
  await cache.refresh(cache.ensure(query))
})
