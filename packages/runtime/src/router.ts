import { bindLoader, Routine, type RoutineController, type CompiledLoader } from './async.js'

type Values = Readonly<Record<string, string | undefined>>

export type RouteLocation = {
  readonly name: string
  readonly path: string
  readonly fullPath: string
  readonly params: Values
  readonly query: Values
}

type NamedDestination = {
  name: string
  params?: Record<string, string | readonly string[] | undefined>
}

type Destination = string | NamedDestination
type Result = void | boolean | Destination
export type Loader = (to: RouteLocation) => Promise<void>
export type Middleware = (to: RouteLocation, from: RouteLocation | undefined) => Promise<Result>

type Route = {
  name?: string | symbol | null | undefined
  path: string
  fullPath: string
  params: Record<string, string | string[] | undefined>
  query: Record<string, string | null | (string | null)[] | undefined>
  matched: readonly { meta: { middleware?: readonly Middleware[] } }[]
  redirectedFrom?: object | undefined
}

type GuardOptions = {
  app: { pinia: object }
  globals: readonly Middleware[]
  resolve: (target: Destination) => Pick<Route, 'fullPath' | 'matched'>
  signal?: AbortSignal | undefined
}

// The compiler supplies the hidden Routine context and explicitly binds
// store calls to its Pinia root, even after an await in concurrent SSR.
export const defineRouteMiddleware = (body: Middleware): Middleware => {
  return bindLoader(body as unknown as CompiledLoader<Parameters<Middleware>, Result>)
}

export const defineLoader = (body: Loader): Loader => {
  return bindLoader(body as unknown as CompiledLoader<Parameters<Loader>, void>)
}

const values = (input: Route['params'] | Route['query']): Values => {
  const result = Object.create(null)
  for (const [key, raw] of Object.entries(input)) {
    const value = Array.isArray(raw) ? raw[0] : raw
    if (value !== undefined) result[key] = value ?? ''
  }
  return result
}

export const routeLocation = (route: Route): RouteLocation => {
  const { name, path, fullPath, params, query } = route
  // Go's RawQuery omits a bare trailing '?'. Keep empty required
  // catch-all parameters distinct from absent optional parameters.
  return {
    name: name as string,
    path,
    fullPath: fullPath === path + '?' ? path : fullPath,
    params: values(params),
    query: values(query),
  }
}

const checkTarget = (path: string) => {
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    /[\\#]|[^\x21-\x7e]/.test(path) ||
    path
      .split('?')[0]
      .split('/')
      .some(part => ['.', '..'].includes(decodeURIComponent(part)))
  ) {
    throw new Error('Invalid internal redirect')
  }
}

const maxRedirects = 10

const checkRedirect = (seen: Set<string>, path: string) => {
  if (seen.has(path) || seen.size > maxRedirects) throw new Error('Redirect loop or too many redirects')
}

// Install one guard per router, before installing the router on the Vue app.
// The original redirectedFrom object identifies a chain across beforeEach calls.
export const createNavigationGuard = ({ app, globals, resolve, signal }: GuardOptions) => {
  const chains = new WeakMap<object, Set<string>>()
  let pending: RoutineController | undefined

  return async (to: Route, from: Route): Promise<string | false | undefined> => {
    pending?.cancel()
    const ctx = Routine.createContext({ signal, app })
    pending = ctx

    try {
      const first = to.redirectedFrom ?? to
      const seen = chains.get(first) ?? new Set()
      const target = routeLocation(to)
      checkRedirect(seen, target.fullPath)
      seen.add(target.fullPath)

      const previous = from.matched.length ? routeLocation(from) : undefined
      // Merged to.meta would discard a parent layout's middleware.
      const rules = new Set([...globals, ...to.matched.flatMap(record => record.meta.middleware ?? [])])
      for (const rule of rules) {
        const result = await Routine.run(ctx, rule, target, previous)
        if (result === undefined || result === true) continue
        if (result === false) return false

        if (typeof result === 'string') checkTarget(result)
        const dest = resolve(result as Destination)
        checkTarget(dest.fullPath)
        if (!dest.matched.length) throw new Error('Unknown redirect destination')
        checkRedirect(seen, dest.fullPath)
        chains.set(first, seen)
        return dest.fullPath
      }
    } catch (error) {
      // Vue Router will classify this navigation as superseded. Never
      // forward a stale redirect, error or cancellation to the new one.
      if (pending === ctx) throw error
    } finally {
      if (pending === ctx) pending = undefined
      ctx.cancel()
    }
  }
}
