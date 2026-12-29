import { useMutation } from '@pinia/colada'
import { hasInjectionContext, inject, type InjectionKey } from 'vue'
import { bindQuery } from './async.js'

export type Query<Input, Output> = {
  (params: Input, signal?: AbortSignal): Promise<Output>
  readonly path: string
}

type EndpointContract = {
  params: string[]
  input?: string
  output: string
  records: Record<string, Record<string, string>>
}

const maxBodyBytes = 2 * 1024 * 1024

const readRecord = async (response: Response, intent: 'Query' | 'Mutation') => {
  if (response.status !== 200) throw new Error(`${intent} failed with HTTP ${response.status}`)
  if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new Error('Expected JSON response')
  }

  // Count decoded bytes, including chunked responses without Content-Length.
  if (!response.body) throw new Error('Expected a JSON record')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBodyBytes) {
        await reader.cancel()
        throw new Error('JSON response too large')
      }
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    reader.releaseLock()
  }

  const result = JSON.parse(text + decoder.decode())
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Expected a JSON record')
  return result
}

// Mirror the generated Go structs. Missing scalars get their zero value,
// missing required arrays become [], and required objects must be present.
const decode = (value: unknown, type: string, records: EndpointContract['records']): unknown => {
  const [base, absence] = type.split('|')
  if (value == null && absence === 'undefined' && !base.startsWith('[]')) return undefined
  if (value === undefined && absence === 'undefined') return undefined
  if (value == null && absence === 'null') return null

  if (base.startsWith('[]')) {
    if (value === undefined) return []
    if (!Array.isArray(value)) throw new Error('Expected a JSON array')
    const element = base.slice(2)
    const itemType = records['*' + element] ? '*' + element : element
    return value.map(item => {
      if (item === null) throw new Error('Unexpected null array element')
      return decode(item, itemType, records)
    })
  }

  const fields = records[base]
  if (fields) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a nested JSON record')
    const record = value as Record<string, unknown>
    const result: Record<string, unknown> = {}
    for (const [key, field] of Object.entries(fields)) {
      const fieldValue = decode(Object.hasOwn(record, key) ? record[key] : undefined, field, records)
      if (fieldValue !== undefined) result[key] = fieldValue
    }
    return result
  }

  if (base === 'string' && (value == null || typeof value === 'string')) return value ?? ''
  if (base === 'bool' && (value == null || typeof value === 'boolean')) return value ?? false
  if (base === 'float64' && (value == null || Number.isFinite(value))) return value ?? 0
  throw new Error('Unexpected JSON field type')
}

type QueryOptions = { method: 'GET' | 'POST' }

type RequestOptions = {
  signal?: AbortSignal
  body?: string
}

const checkPath = (path: string) => {
  if (!/^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) {
    throw new Error('Expected a local /api/ path')
  }
}

export type RequestStrategy = (request: {
  endpoint: object
  path: string
  intent: 'Query' | 'Mutation' | 'Navigation'
}) =>
  | {
      credentials?: 'omit' | 'same-origin'
      headers?: Record<string, string>
    }
  | undefined

export const requestStrategyKey: InjectionKey<RequestStrategy> = Symbol('request strategy')

export const currentStrategy = () => (hasInjectionContext() ? inject(requestStrategyKey, undefined) : undefined)

const request = async <Output extends object>(
  endpoint: { readonly path: string },
  url: string,
  options: RequestOptions,
  intent: 'Query' | 'Mutation',
  contract?: EndpointContract,
  strategy = currentStrategy(),
): Promise<Output> => {
  const { signal, body } = options
  const policy = strategy?.({ endpoint, path: endpoint.path, intent })
  const headers: Record<string, string> = { ...policy?.headers, Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    body,
    signal,
    cache: 'no-store',
    credentials: policy?.credentials ?? 'omit',
    redirect: 'error',
    mode: 'same-origin',
    headers,
  })
  const record = await readRecord(response, intent)
  if (!contract) return record
  return decode(record, contract.output, contract.records) as Output
}

const jsonBody = (params: object, contract?: EndpointContract) => {
  const record = contract?.input ? decode(params, contract.input, contract.records) : params
  const body = JSON.stringify(record)
  if (!body?.startsWith('{')) throw new Error('Expected a JSON request record')
  return body
}

export function defineQuery<Input extends { [K in keyof Input]-?: string }, Output extends object>(
  path: `/api/${string}`,
  options?: { method: 'GET' },
): Query<Input, Output>
export function defineQuery<Input extends object, Output extends object>(
  path: `/api/${string}`,
  options: { method: 'POST' },
): Query<Input, Output>
// The Vite transform supplies the contract before TypeScript erases the types.
export function defineQuery<Input extends object, Output extends object>(
  path: `/api/${string}`,
  options?: QueryOptions,
  contract?: EndpointContract,
): Query<Input, Output> {
  checkPath(path)
  const method = options?.method ?? 'GET'
  if (method !== 'GET' && method !== 'POST') throw new Error('Expected query method GET or POST')

  const load = async (
    params: Input,
    signal?: AbortSignal,
    checkCancelled?: () => void,
    app?: { strategy?: RequestStrategy },
  ): Promise<Output> => {
    if (method === 'POST') {
      const body = jsonBody(params, contract)
      checkCancelled?.()
      return request(endpoint, path, { body, signal }, 'Query', contract, app?.strategy)
    }

    const query = new URLSearchParams()
    for (const key of contract?.params ?? Object.keys(params)) {
      const value = params[key as keyof Input]
      if (typeof value !== 'string') throw new Error('Expected a string query parameter ' + key)
      query.set(key, value)
    }
    query.sort()

    const url = query.size ? path + '?' + query : path
    // URL encoding can exhaust the deadline before the timer callback runs.
    checkCancelled?.()
    return request(endpoint, url, { signal }, 'Query', contract, app?.strategy)
  }

  const endpoint = Object.assign(bindQuery(load), { path })
  return endpoint
}

export const defineMutation = <Input extends object, Output extends object>(
  path: `/api/${string}`,
  contract?: EndpointContract,
) => {
  checkPath(path)
  const endpoint = {
    path,
    useMutation() {
      const strategy = currentStrategy()
      const mutation = useMutation({
        mutation: async (params: Input, { signal }) => {
          if (typeof window === 'undefined') throw new Error('Mutations require a browser')
          return request<Output>(
            endpoint,
            path,
            { signal, body: jsonBody(params, contract) },
            'Mutation',
            contract,
            strategy,
          )
        },
      })
      return {
        data: mutation.data,
        error: mutation.error,
        isLoading: mutation.isLoading,
        reset: mutation.reset,
        mutateAsync: mutation.mutateAsync,
      }
    },
  }
  return endpoint
}
