import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { useQueryCache } from '@pinia/colada'
import { greeting } from '../core/greeting.go'

export default defineRouteMiddleware(async () => {
  const cache = useQueryCache()
  const state = await cache.refresh(cache.ensure(greeting()))
  return state.data === 'from Go'
})
