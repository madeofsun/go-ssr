import { defineRouteMiddleware } from '@vue-go/runtime/router'
import { usePortfolioStore } from '../stores/portfolio.go'

export default defineRouteMiddleware(async (to, from) => {
  // Later navigations refresh in place, preserving local trades and selections.
  if (from !== undefined) return true
  const portfolio = usePortfolioStore()
  if (portfolio.model.positions.length > 0) return true

  const range = to.query.range ?? '6M'
  return await portfolio.initialize({ page: to.name, range: range === '' ? '6M' : range })
})
