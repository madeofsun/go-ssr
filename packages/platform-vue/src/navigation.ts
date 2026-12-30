import type { RequestStrategy } from '@go-ssr/runtime/data'
import { loadRouteLocation, START_LOCATION, type RouteLocation as VueRoute, type Router } from 'vue-router'
import { routeLocation, type createNavigationGuard, type RouteLocation } from '@go-ssr/runtime/router'
import { createError } from '@go-ssr/runtime/errors'
import type { QuerySnapshot } from './index.js'

type ValueDependencies = {
  all?: boolean
  keys?: string[]
}

type Dependencies = {
  name?: boolean
  path?: boolean
  fullPath?: boolean
  params?: ValueDependencies
  query?: ValueDependencies
}

export type LoaderState = {
  name: string
  dependencies: Dependencies
}

type LoaderResponse = {
  loaders?: LoaderState[]
  queries?: QuerySnapshot[]
  redirect?: string
  cancelled?: boolean
}

type MatchedRecord = VueRoute['matched'][number]
type RegisteredLoader = NonNullable<MatchedRecord['meta']['loaders']>[number]
export const nativeLoaders = (record: MatchedRecord) => {
  const loaders = new Set(record.meta.loaders)
  for (const mod of Object.values(record.mods ?? {})) {
    if (!mod || typeof mod !== 'object') continue
    for (const value of Object.values(mod)) {
      const loader = value as RegisteredLoader
      if (typeof loader === 'function' && typeof loader._?.getEntry === 'function') loaders.add(loader)
    }
  }
  return [...loaders].filter(loader => loader._.options.server !== false)
}

const loaderNames = ({ matched }: Pick<VueRoute, 'matched'>) => {
  const names: string[] = []
  for (const record of matched) {
    if (!record.meta.loader && !nativeLoaders(record).length) continue
    if (typeof record.name !== 'string') throw new Error('Navigation loaders require named route records')
    names.push(record.name)
  }
  return names
}

const changedValues = (
  dependencies: ValueDependencies | undefined,
  to: RouteLocation['params'],
  from: RouteLocation['params'],
) => {
  const keys = dependencies?.all ? [...Object.keys(to), ...Object.keys(from)] : dependencies?.keys
  return keys?.some(key => to[key] !== from[key])
}

const changed = (deps: Dependencies, to: RouteLocation, from: RouteLocation) =>
  (deps.name && to.name !== from.name) ||
  (deps.path && to.path !== from.path) ||
  (deps.fullPath && to.fullPath !== from.fullPath) ||
  changedValues(deps.params, to.params, from.params) ||
  changedValues(deps.query, to.query, from.query)

export const loaderLocation = (route: VueRoute): RouteLocation => {
  const target = routeLocation(route)
  const fullPath = target.fullPath.split('#')[0]
  return { ...target, fullPath: fullPath === target.path + '?' ? target.path : fullPath }
}

const statusMessages: Record<number, string> = {
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  500: 'Internal Server Error',
  504: 'Gateway Timeout',
}

const navigationError = async (response: Response) => {
  const status = response.status
  if (response.headers.get('content-type')?.split(';')[0] === 'application/json') {
    const body = await response.json().catch(() => undefined)
    const error = body?.error
    if (error?.status === status && typeof error.message === 'string') {
      return createError({
        status,
        message: error.message,
        statusText: typeof error.statusText === 'string' ? error.statusText : undefined,
      })
    }
  }

  // A host can reject the request before it reaches the navigation handler.
  return createError({ status, message: statusMessages[status] ?? 'Navigation failed' })
}

const request = async (
  endpoint: string | undefined,
  fullPath: string,
  names: string[],
  signal: AbortSignal,
  strategy?: RequestStrategy,
) => {
  if (!endpoint) throw new Error('Set navigationEndpoint to the mounted Go navigation handler')
  const selected = JSON.stringify(names).replace(
    /[^\x20-\x7e]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  )
  const policy = strategy?.({ endpoint: { path: endpoint }, path: endpoint + fullPath, intent: 'Navigation' })
  const response = await fetch(endpoint + fullPath, {
    signal,
    credentials: policy?.credentials ?? 'omit',
    redirect: 'error',
    mode: 'same-origin',
    headers: { ...policy?.headers, Accept: 'application/json', 'x-route-loaders': selected },
  })
  if (!response.ok) throw await navigationError(response)
  const data = (await response.json()) as LoaderResponse
  if (data.redirect || data.cancelled) return data
  const received = new Set(data.loaders?.map(item => item.name))
  if (received.size !== names.length || names.some(name => !received.has(name))) {
    throw new Error('Navigation response is missing selected loaders')
  }
  return data
}

type QueryUpdate = (query: QuerySnapshot) => void

// The router may move on before it starts a loader for the old location.
// Keep superseded locations aborted until the router drops them.
export const navigationSignals = new WeakMap<VueRoute, AbortSignal>()

type PendingRead = {
  controller: AbortController
  updates?: QueryUpdate[]
}

type Pending = PendingRead & {
  origin: VueRoute
  response: Promise<LoaderResponse | undefined>
  data?: LoaderResponse
  error?: unknown
}

export const navigationLoaders = (
  router: Router,
  endpoint: string | undefined,
  seed: LoaderState[] | undefined,
  merge: (queries: QuerySnapshot[]) => void,
  guard?: ReturnType<typeof createNavigationGuard>,
  strategy?: RequestStrategy,
  stage?: (snapshots: readonly QuerySnapshot[], signal: AbortSignal) => void,
) => {
  if (
    endpoint !== undefined &&
    (!endpoint.startsWith('/') || endpoint.startsWith('//') || endpoint.endsWith('/') || /[?#\\\s]/.test(endpoint))
  ) {
    throw new Error('navigationEndpoint must be a same-origin path prefix without a trailing slash')
  }

  const active = new Map(seed?.map(({ name, dependencies }) => [name, dependencies]))
  const redirects = new WeakMap<VueRoute, Set<string>>()
  let initial: RouteLocation | undefined
  let navigating: Pending | undefined

  // A mutation may finish after the request starts but before its route
  // module is ready. Carry updates only on that read, through publication.
  const updatePending = (update: QueryUpdate) => {
    navigating?.updates?.push(update)
  }

  const publish = (data: LoaderResponse, read: PendingRead) => {
    if (data.queries) {
      for (const update of read.updates ?? []) {
        for (const query of data.queries) update(query)
      }
      merge(data.queries)
    }
    for (const { name, dependencies } of data.loaders ?? []) active.set(name, dependencies)
  }

  const supersede = () => {
    navigating?.controller.abort()
    navigating = undefined
  }

  // Leave guards precede beforeEach, and duplicate destinations skip it.
  // Observe each public navigation and history traversal before either case.
  const observe =
    (navigate: Router['push']): Router['push'] =>
    to => {
      const result = navigate(to)
      supersede()
      return result
    }
  router.push = observe(router.push)
  router.replace = observe(router.replace)
  router.options.history.listen(() => {
    if (!router.listening) return
    supersede()
  })

  // Vue Router reports only the terminal location of a redirect chain,
  // including when it ends in a duplicate without running another guard.
  const attemptFor = (to: VueRoute) => (navigating?.origin === (to.redirectedFrom ?? to) ? navigating : undefined)

  router.beforeEach(async (to, from) => {
    // Internal redirects and the initial browser navigation bypass push.
    supersede()
    const controller = new AbortController()
    const attempt: Pending = { origin: to.redirectedFrom ?? to, controller, response: Promise.resolve(undefined) }
    navigating = attempt
    navigationSignals.set(to, controller.signal)

    try {
      const decision = await guard?.(to, from)
      if (controller.signal.aborted) return
      if (decision !== undefined) return decision

      // A lazy page can register loaders through its module exports alone.
      if (
        to.matched.some(
          record =>
            !record.meta.loader && !record.meta.loaders?.length && typeof record.components?.default === 'function',
        )
      ) {
        await loadRouteLocation(to)
        if (controller.signal.aborted) return
      }
      const names = loaderNames(to)
      const target = loaderLocation(to)
      if (from === START_LOCATION) initial ??= target
      const previous = from === START_LOCATION ? initial! : loaderLocation(from)
      const selected = names.filter(name => {
        const deps = active.get(name)
        return !deps || changed(deps, target, previous)
      })

      if (!selected.length) {
        if (names.length) stage?.([], controller.signal)
        return
      }

      attempt.updates = []
      attempt.response = request(endpoint, target.fullPath, selected, controller.signal, strategy).catch(error => {
        attempt.error = error
        return undefined
      })
      // Resolve route modules while Go executes the loaders. Vue Router uses
      // the resolved modules for beforeRouteEnter and for the next render.
      await loadRouteLocation(to)
    } catch (error) {
      if (!controller.signal.aborted) throw error
    }
  })

  router.beforeResolve(async to => {
    const attempt = attemptFor(to)
    if (!attempt) return
    const data = await attempt.response
    if (attempt.controller.signal.aborted) return
    if (attempt.error) throw attempt.error
    if (!data) return
    if (data.cancelled) return false
    if (data.redirect) {
      const seen = redirects.get(attempt.origin) ?? new Set<string>()
      seen.add(loaderLocation(to).fullPath)
      if (seen.has(data.redirect) || seen.size > 10) throw new Error('Navigation loader redirect loop')
      redirects.set(attempt.origin, seen)
      return data.redirect
    }
    attempt.data = data
    if (data.queries) stage?.(data.queries, attempt.controller.signal)
  })

  const finish = (to: VueRoute) => {
    const attempt = attemptFor(to)
    if (!attempt) return
    navigating = undefined
    attempt.controller.abort()
    return attempt
  }

  router.afterEach((to, _, failure) => {
    if (!failure) navigationSignals.delete(to)
    const attempt = finish(to)
    if (failure) return
    const names = new Set(loaderNames(to))
    for (const name of active.keys()) {
      if (!names.has(name)) active.delete(name)
    }
    if (attempt?.data) publish(attempt.data, attempt)
  })
  router.onError((_, to) => finish(to))

  return { updatePending }
}
