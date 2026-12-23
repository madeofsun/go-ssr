import { bindQuery } from './async.js'

export type Query<Input, Output> = {
  (params: Input, signal?: AbortSignal): Promise<Output>
  readonly path: string
}

// The compiler turns the same declaration into a context-aware Go function.
export const defineQuery = <Input extends { [K in keyof Input]-?: string }, Output extends object>(
  path: `/api/${string}`,
): Query<Input, Output> => {
  if (!/^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) {
    throw new Error('Expected a local /api/ path')
  }

  const load = async (params: Input, signal?: AbortSignal): Promise<Output> => {
    const url = path + '?' + new URLSearchParams(params as Record<string, string>)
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
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Expected a JSON record')
    return result
  }

  return Object.assign(bindQuery(load), { path })
}
