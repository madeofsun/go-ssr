import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { useQueryCache } from '@pinia/colada'
import { greeting } from '../core/greeting.go'

export default defineRouteMiddleware(async to => {
  const target = to.params.target
  if (target === undefined || target === 'Error' || target === 'Cold') return true

  const cache = useQueryCache()
  const state = await cache.refresh(cache.ensure(greeting(target)))
  return state.data !== ''
})
