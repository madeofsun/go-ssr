import { useQueryCache } from '@pinia/colada'
import { defineLoader } from '@go-ssr/runtime/router'
import { greeting } from '../core/greeting.go'

export default defineLoader(async to => {
  const target = to.params.subject
  if (target === undefined) return

  const cache = useQueryCache()
  try {
    await cache.refresh(cache.ensure(greeting(target)))
  } catch {
    // The page handles a failed greeting through the accepted error snapshot.
    return
  }
})
