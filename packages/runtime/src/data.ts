import { bindQuery } from './async.js'

export type Query<Input, Output> = {
  (params: Input, signal?: AbortSignal): Promise<Output>
  readonly path: string
}

type QueryContract = {
  params: string[]
  output: string
  records: Record<string, Record<string, string>>
}

const maxBodyBytes = 2 * 1024 * 1024

const readRecord = async (response: Response) => {
  if (response.status !== 200) throw new Error(`Query failed with HTTP ${response.status}`)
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
const decode = (value: unknown, type: string, records: QueryContract['records']): unknown => {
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

// The Vite transform supplies the contract before TypeScript erases the types.
export const defineQuery = <Input extends { [K in keyof Input]-?: string }, Output extends object>(
  path: `/api/${string}`,
  contract?: QueryContract,
): Query<Input, Output> => {
  if (!/^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)) {
    throw new Error('Expected a local /api/ path')
  }

  const load = async (params: Input, signal?: AbortSignal, checkCancelled?: () => void): Promise<Output> => {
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
    const response = await fetch(url, {
      signal,
      cache: 'no-store',
      redirect: 'error',
      mode: 'same-origin',
      headers: { Accept: 'application/json' },
    })
    const record = await readRecord(response)
    if (!contract) return record
    return decode(record, contract.output, contract.records) as Output
  }

  return Object.assign(bindQuery(load), { path })
}
