import { bindLoader, Routine } from './async.mjs'

// The compiler supplies the hidden Routine context and explicitly binds
// store calls to its Pinia root, even after an await in concurrent SSR.
export function defineRouteMiddleware(body) {
  return bindLoader(body)
}

function values(input) {
  const result = Object.create(null)
  for (const [key, raw] of Object.entries(input)) {
    const value = Array.isArray(raw) ? raw[0] : raw
    if (value !== undefined) result[key] = value ?? ''
  }
  return result
}

function location(route) {
  const { name, path, fullPath, params, query } = route
  // Go's RawQuery omits a bare trailing '?'. Keep empty required
  // catch-all parameters distinct from absent optional parameters.
  return {
    name,
    path,
    fullPath: fullPath === path + '?' ? path : fullPath,
    params: values(params),
    query: values(query),
  }
}

function checkTarget(path) {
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

// Install one guard per router, before installing the router on the Vue app.
// The original redirectedFrom object identifies a chain across beforeEach calls.
export function createNavigationGuard({ app, globals, resolve, signal }) {
  const chains = new WeakMap()
  let pending

  return async (to, from) => {
    pending?.cancel()
    const ctx = (pending = Routine.createContext({ signal, app }))

    try {
      const first = to.redirectedFrom ?? to
      const seen = chains.get(first) ?? new Set()
      const target = location(to)
      if (seen.has(target.fullPath) || seen.size > 10) throw new Error('Redirect loop or too many redirects')
      seen.add(target.fullPath)

      const previous = from.matched.length ? location(from) : undefined
      // Merged to.meta would discard a parent layout's middleware.
      const rules = new Set([...globals, ...to.matched.flatMap(record => record.meta.middleware ?? [])])
      for (const rule of rules) {
        const result = await Routine.run(ctx, rule, target, previous)
        if (result === undefined || result === true) continue
        if (result === false) return false

        if (typeof result === 'string') checkTarget(result)
        const dest = resolve(result)
        checkTarget(dest.fullPath)
        if (!dest.matched.length) throw new Error('Unknown redirect destination')
        if (seen.has(dest.fullPath) || seen.size > 10) throw new Error('Redirect loop or too many redirects')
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
