import { getCurrentContext, type UseDataLoader, type UseDataLoaderResult } from 'vue-router/experimental'
import { nativeLoaders, navigationSignals } from './navigation.js'
import { scopeQuery } from '@go-ssr/runtime/async'
import {
  computed,
  createSSRApp,
  getCurrentInstance,
  inject,
  nextTick,
  onMounted,
  shallowRef,
  ssrContextKey,
  toValue,
  type App,
} from 'vue'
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

type LoaderRefs = Pick<UseDataLoaderResult<unknown, unknown>, 'data' | 'error' | 'isLoading'>

// Navigation still waits for browser-only loaders. Each hydrating component
// must see the empty SSR refs until Vue has adopted its own DOM subtree.
export const useLoaderResult = (loader: UseDataLoader): LoaderRefs => {
  if (loader._?.options.server !== false) return loader()
  if (inject(ssrContextKey, null)) {
    return { data: shallowRef(), error: shallowRef(null), isLoading: shallowRef(false) }
  }

  const live = loader()
  if (!getCurrentInstance()?.vnode.el) return live

  const mounted = shallowRef(false)
  onMounted(() => {
    mounted.value = true
  })
  return {
    data: computed(() => (mounted.value ? live.data.value : undefined)),
    error: computed(() => (mounted.value ? live.error.value : null)),
    isLoading: computed(() => mounted.value && live.isLoading.value),
  }
}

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

  let owner: object | undefined
  const ensure = cache.ensure
  cache.ensure = (options, previous) => {
    if (!server) retain(rendering)
    if (!owner || !options.query) return ensure(options, previous)
    const query = options.query
    const app = owner
    return ensure(
      {
        ...options,
        query(context) {
          scopeQuery(context.signal, app)
          return query(context)
        },
      },
      previous,
    )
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
  // The Router plugin reads the pending response during beforeResolve.
  // Publish to active query observers only once navigation has committed.
  let pending: Map<string, QuerySnapshot> | undefined
  const staged = <TData, TError, TInitial extends TData | undefined>(entry: UseQueryEntry<TData, TError, TInitial>) => {
    if (!pending) return
    const [active, router, to] = getCurrentContext()
    if (!active || !router || !to) return
    const native = to.matched.some(record => nativeLoaders(record).some(loader => loader._.getEntry(router) === active))
    if (!native) return
    const snapshot = pending.get(toCacheKey(entry.key))
    // The dependency tracker can keep a route active across query changes.
    // In that case the router must reuse the accepted cache entry.
    if (!snapshot) return entry.state.value.status !== 'pending' ? settled(entry) : undefined
    if (snapshot.error) return Promise.reject(new Error('Query failed'))
    return Promise.resolve({ status: 'success' as const, data: snapshot.data as TData, error: null })
  }
  // Router and Colada create different signals. Only cancel a pending
  // request started by this navigation, never an existing or newer read.
  const navigationRead = <Data, Err, Initial extends Data | undefined>(
    entry: UseQueryEntry<Data, Err, Initial>,
    run: () => Promise<typeof entry.state.value>,
  ) => {
    const [, , to] = getCurrentContext()
    const signal = to && navigationSignals.get(to)
    if (!signal) return run()
    if (signal.aborted) return Promise.resolve(entry.state.value)

    const previous = entry.pending
    const result = run()
    const pending = entry.pending
    if (!pending) return result

    return new Promise<typeof entry.state.value>((resolve, reject) => {
      const cancel = () => {
        if (previous !== pending && entry.pending === pending) cache.cancel(entry)
        resolve(entry.state.value)
      }
      if (signal.aborted) cancel()
      else signal.addEventListener('abort', cancel, { once: true })
      result.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
    })
  }
  const serverReads = new WeakSet()
  cache.refresh = (entry, options) => {
    const result = staged(entry)
    if (result) return result
    if (reuse(entry, false)) return settled(entry)
    if (server) {
      const pending = entry.pending
      if (pending && !pending.abortController.signal.aborted) return pending.refreshCall
      if (serverReads.has(entry) && entry.state.value.status !== 'pending') return settled(entry)
      serverReads.add(entry)
    }
    return navigationRead(entry, () => refresh(entry, options))
  }
  cache.fetch = (entry, options) => {
    const result = staged(entry)
    if (result) return result
    if (reuse(entry, true)) return settled(entry)
    if (server) serverReads.add(entry)
    return navigationRead(entry, () => fetch(entry, options))
  }

  return {
    scope(app) {
      owner = app
    },
    stage(snapshots, signal) {
      const staged = new Map(snapshots.map(item => [toCacheKey(item.key), item]))
      pending = staged
      signal.addEventListener(
        'abort',
        () => {
          if (pending === staged) pending = undefined
        },
        { once: true },
      )
    },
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
