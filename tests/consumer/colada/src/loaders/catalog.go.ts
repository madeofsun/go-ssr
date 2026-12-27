import { useQueryCache } from '@pinia/colada'
import { defineLoader } from '@go-ssr/runtime/router'
import { greeting } from '../core/greeting.go'

export default defineLoader(async to => {
  const cache = useQueryCache()
  const region = to.query.region
  const key = region === undefined ? 'catalog' : region
  await cache.refresh(cache.ensure(greeting(key)))
})
