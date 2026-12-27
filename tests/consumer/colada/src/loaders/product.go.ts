import { useQueryCache } from '@pinia/colada'
import { defineLoader } from '@go-ssr/runtime/router'
import { greeting } from '../core/greeting.go'

export default defineLoader(async to => {
  const id = to.params.id
  if (id === undefined) return

  const cache = useQueryCache()
  const item = await cache.refresh(cache.ensure(greeting(id)))
  if (item.status !== 'success') return
  if (id === 'local') return

  const currency = to.query.currency
  const unit = currency === undefined ? 'USD' : currency
  await cache.refresh(cache.ensure(greeting(item.data + unit)))
})
