import { defineColadaLoader } from 'vue-router/experimental/pinia-colada'
import { routeLocation } from '@go-ssr/runtime/router'
import { portfolioQueryOptions } from '../core/portfolio.go'

export const usePortfolioLoader = defineColadaLoader(destination => {
  const to = routeLocation(destination)
  const range = to.query.range ?? '6M'
  return portfolioQueryOptions({ page: to.name, range: range === '' ? '6M' : range })
})
