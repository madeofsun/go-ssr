import { bindQuery } from './async.mjs'

// The compiler turns the same declaration into a context-aware Go function.
export function defineQuery(path) {
  if (!/^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) {
    throw new Error('Expected a local /api/ path')
  }
  async function load(params, signal) {
    const url = path + '?' + new URLSearchParams(params)
    const response = await fetch(url, {
      signal,
      cache: 'no-store',
      redirect: 'error',
      mode: 'same-origin',
      headers: { Accept: 'application/json' },
    })
    if (!response.ok) throw new Error(`Query failed with HTTP ${response.status}`)
    if (response.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      throw new Error('Expected JSON response')
    }
    const result = await response.json()
    if (!result || typeof result !== 'object' || Array.isArray(result))
      throw new Error('Expected a JSON record')
    return result
  }
  return Object.assign(bindQuery(load), { path })
}
