import { createSSRApp, type App } from 'vue'
import {
  hydrateQueryCache,
  PiniaColada,
  PiniaColadaSSRNoGc,
  toCacheKey,
  useMutationCache,
  useQueryCache,
} from '@pinia/colada'
import type { QueryAdapter, QuerySnapshot } from './index.js'

// Memory history runs guards before root props are available. Create the
// cache in an injection context now, and reuse that Pinia for rendering.
export const colada: QueryAdapter = (pinia, seed) => {
  const server = typeof window === 'undefined'
  createSSRApp({})
    .use(pinia)
    .use(PiniaColada, { pinia, plugins: server ? [PiniaColadaSSRNoGc()] : [] })
  const cache = useQueryCache(pinia)
  if (seed) {
    const entries: Parameters<typeof hydrateQueryCache>[1] = {}
    for (const { key, data, ageMs } of seed) {
      entries[toCacheKey(key)] = [data, null, ageMs, {}]
    }
    hydrateQueryCache(cache, entries)
  }

  return {
    storeIds: [cache.$id, useMutationCache.$id],
    install(app: App) {
      app.use(PiniaColada, { pinia })
    },
    snapshot() {
      const now = Date.now()
      const result: QuerySnapshot[] = []
      for (const entry of cache.getEntries()) {
        const state = entry.state.value
        if (state.status !== 'success') continue
        const key = entry.key
        if (!key.every((part): part is string => typeof part === 'string')) {
          throw new Error('Shared Colada keys require string segments')
        }
        result.push({ key, data: state.data, ageMs: Math.max(0, now - entry.when) })
      }
      return result
    },
  }
}
