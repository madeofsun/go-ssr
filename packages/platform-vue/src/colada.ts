import { computed, createSSRApp, getCurrentInstance, nextTick, onMounted, toValue, type App } from 'vue'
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
import { captureLoaderResults } from './router-view.js'
import type { QueryAdapter, QuerySnapshot } from './index.js'

type Batch = WeakSet<object>

// Memory history runs guards before root props are available. Create the
// cache in an injection context now, and reuse that Pinia for rendering.
export const colada: QueryAdapter = (pinia, seed) => {
  const server = typeof window === 'undefined'
  createSSRApp({})
    .use(pinia)
    .use(PiniaColada, { pinia, plugins: server ? [PiniaColadaSSRNoGc()] : [] })
  const cache = useQueryCache(pinia)
  const hydrated = new WeakSet()
  let firstNavigation = !server && seed !== undefined
  let rendering: Batch | undefined
  const mounting = new WeakMap<object, Batch>()

  const retain = (batch: Batch | undefined) => {
    const instance = getCurrentInstance()
    if (!instance || instance.isMounted || mounting.has(instance)) return

    for (let parent = instance.parent; parent && !batch; parent = parent.parent) {
      batch = mounting.get(parent)
    }
    // A vnode already has a DOM node during hydration setup.
    if (!batch && instance.vnode.el) batch = hydrated
    if (!batch) return

    // Descendants can start setup after their parent has awaited, and Vue
    // defers mounted hooks until the enclosing Suspense resolves.
    mounting.set(instance, batch)
    onMounted(() => queueMicrotask(() => mounting.delete(instance)), instance)
  }

  if (seed) {
    const entries: Parameters<typeof hydrateQueryCache>[1] = {}
    for (const { key, data, ageMs, error } of seed) {
      entries[toCacheKey(key)] = [data, error ? new Error('Query failed') : null, ageMs, {}]
    }
    hydrateQueryCache(cache, entries)
    for (const entry of cache.getEntries()) hydrated.add(entry)
  }

  if (!server) {
    const ensure = cache.ensure
    cache.ensure = (options, previous) => {
      retain(rendering)
      return ensure(options, previous)
    }
  }

  const reuse = (entry: object, force: boolean) => {
    if (firstNavigation && hydrated.has(entry)) return true
    if (!force && rendering?.has(entry)) return true

    const instance = getCurrentInstance()
    if (!instance) return false
    const batch = mounting.get(instance)
    return batch?.has(entry) && (!force || batch === hydrated)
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
    if (reuse(entry, false)) return settled(entry)
    if (server) {
      const pending = entry.pending
      if (pending && !pending.abortController.signal.aborted) return pending.refreshCall
      if (serverReads.has(entry) && entry.state.value.status !== 'pending') return settled(entry)
      serverReads.add(entry)
    }
    return refresh(entry, options)
  }
  cache.fetch = (entry, options) => {
    if (reuse(entry, true)) return settled(entry)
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
      app.provide(captureLoaderResults, () => {
        const batch = rendering
        return () => retain(batch)
      })
    },
    merge(snapshots) {
      const now = Date.now()
      const batch = new WeakSet()
      rendering = batch
      for (const { key, data, error, ageMs } of snapshots) {
        const failure = error ? new Error('Query failed') : null
        let entry = cache.get(key)
        if (entry) {
          batch.add(entry)
          cache.cancel(entry)
          cache.setEntryState(
            entry,
            failure
              ? { data: data === undefined ? entry.state.value.data : data, error: failure, status: 'error' }
              : { data, error: null, status: 'success' },
          )
          entry.when = now - ageMs
        } else {
          hydrateQueryCache(cache, { [toCacheKey(key)]: [data, failure, ageMs, {}] })
          entry = cache.get(key)!
          batch.add(entry)
        }
      }
      // Existing components change their reactive keys during this flush.
      void nextTick().then(() => {
        if (rendering === batch) rendering = undefined
      })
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
