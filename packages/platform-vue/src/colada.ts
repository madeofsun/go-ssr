import { computed, createSSRApp, getCurrentInstance, onMounted, toValue, type App } from 'vue'
import {
  hydrateQueryCache,
  PiniaColada,
  PiniaColadaSSRNoGc,
  toCacheKey,
  useMutationCache,
  useQuery,
  useQueryCache,
  type DefineQueryOptions,
  type UseQueryEntry,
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
  const hydrated = new WeakSet()
  const hydrating = new WeakSet()
  let firstNavigation = !server && seed !== undefined
  if (seed) {
    const entries: Parameters<typeof hydrateQueryCache>[1] = {}
    for (const { key, data, ageMs, error } of seed) {
      entries[toCacheKey(key)] = [data, error ? new Error('Query failed') : null, ageMs, {}]
    }
    hydrateQueryCache(cache, entries)
  }

  if (firstNavigation) {
    for (const entry of cache.getEntries()) hydrated.add(entry)
    const ensure = cache.ensure
    cache.ensure = (options, previous) => {
      const entry = ensure(options, previous)
      const instance = getCurrentInstance()
      // A vnode already has a DOM node during hydration setup. Its mounted
      // hooks can run later if the component is inside async Suspense.
      if (instance?.vnode.el && !instance.isMounted && !hydrating.has(instance)) {
        hydrating.add(instance)
        onMounted(() => queueMicrotask(() => hydrating.delete(instance)), instance)
      }
      return entry
    }
  }

  const reuseSeed = (entry: object) => {
    if (!hydrated.has(entry)) return false
    const instance = getCurrentInstance()
    return firstNavigation || (instance !== null && hydrating.has(instance))
  }
  const settled = <TData, TError, TInitial extends TData | undefined>(
    entry: UseQueryEntry<TData, TError, TInitial>,
  ) => {
    const state = entry.state.value
    return state.status === 'error' ? Promise.reject(state.error) : Promise.resolve(state)
  }

  const { fetch, refresh } = cache
  const serverReads = new WeakSet()
  cache.refresh = (entry, options) => {
    if (reuseSeed(entry)) return settled(entry)
    if (server) {
      const pending = entry.pending
      if (pending && !pending.abortController.signal.aborted) return pending.refreshCall
      if (serverReads.has(entry) && entry.state.value.status !== 'pending') return settled(entry)
      serverReads.add(entry)
    }
    return refresh(entry, options)
  }
  cache.fetch = (entry, options) => {
    if (reuseSeed(entry)) return settled(entry)
    if (server) serverReads.add(entry)
    return fetch(entry, options)
  }

  return {
    storeIds: [cache.$id, useMutationCache.$id],
    finishInitialNavigation() {
      firstNavigation = false
    },
    install(app: App) {
      app.use(PiniaColada, { pinia })
    },
    snapshot() {
      const now = Date.now()
      const result: QuerySnapshot[] = []
      for (const entry of cache.getEntries()) {
        const state = entry.state.value
        if (state.status === 'pending') continue
        const key = entry.key
        if (!key.every((part): part is string => typeof part === 'string')) {
          throw new Error('Shared Colada keys require string segments')
        }
        result.push({
          key,
          data: state.data,
          ageMs: Math.max(0, now - entry.when),
          ...(state.status === 'error' ? { error: true } : {}),
        })
      }
      return result
    },
  }
}

// Keep Colada's reactive refs and lifecycle hooks, and wait for the first
// refresh to settle before Vue renders the component's Suspense subtree.
export const useSuspenseQuery = async <TData, TError = Error, TInitial extends TData | undefined = undefined>(
  options: DefineQueryOptions<TData, TError, TInitial> | (() => DefineQueryOptions<TData, TError, TInitial>),
) => {
  const resolved = computed(() => toValue(options))
  const query = useQuery(() => ({ ...resolved.value, refetchOnMount: false }))
  if (toValue(resolved.value.enabled) !== false) await query.refresh()
  return query
}
