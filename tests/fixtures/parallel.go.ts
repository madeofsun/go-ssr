import { defineQuery } from '@go-ssr/runtime/data'
import { Routine as Task, type RoutineResult } from '@go-ssr/runtime/async'
import { formatUTC as mark } from '@go-ssr/runtime/format'

export type Key = {
  key: string
}

export type Row = {
  name: string
}

export type Pair = {
  primary: Row
  label: string
}

export const fetchRow = defineQuery<Key, Row>('/api/item')

const readRow = async (key: string) => await fetchRow({ key })

export type Snapshot = {
  readonly main: Row
  readonly rows: readonly Row[]
}

const renamed = (row: Row): Row => {
  return { ...row, name: row.name + '!' }
}

export const duplicateCount = (rows: Row[], row: Row): number => {
  if (row.name === '') return 0
  return rows.filter(row => rows.filter(other => other.name === row.name).length > 1).length
}

export const competingFailures = async (): Promise<boolean> => {
  try {
    await Task.parallel({
      first: async (): Promise<void> => {
        throw Error('failed')
      },
      second: async () => await Task.withTimeout(0, async () => 'late'),
    })
    return false
  } catch (error) {
    return Task.isParallelError(error) && !Task.isTimeout(error) && !Task.isCancelled(error)
  }
}

export const rowResult = async (key: string): Promise<RoutineResult<Row>> => {
  return await Task.result(fetchRow({ key }))
}

export const labelFor = async (key: string): Promise<string> => {
  const { main, extra } = await Task.parallel({
    main: async () => await readRow(key),
    extra: () => Task.result(readRow(key + '-extra')),
  })
  if (!extra.ok) return main.name + ':fallback'
  return main.name + ':' + extra.value.name
}

export const widenedRow = async (key: string): Promise<Row | null> => {
  const item: RoutineResult<Row | null> = await Task.result(async (): Promise<Row> => await readRow(key))
  return item.ok ? item.value : null
}

export const widenedHelper = async (key: string) => {
  const item: RoutineResult<Row | null> = await rowResult(key)
  return item
}

export const widenedTimeout = async (key: string): Promise<RoutineResult<Row | null>> => {
  return await Task.withTimeout(1000, async (): Promise<RoutineResult<Row>> => await rowResult(key))
}

export const chooseRow = async (key: string) => {
  const row = await rowResult(key)
  const empty: RoutineResult<Row | null> = await Task.result(async () => null)
  const first = key !== '' ? row : empty
  const last = key === '' ? empty : row
  return key === '' ? last : first
}

const countResult = async (fail: boolean) => {
  return await Task.result(async () => {
    if (fail) throw Error('count failed')
    return 0
  })
}

export const nestedCount = async (ms: number, fail: boolean): Promise<RoutineResult<RoutineResult<number>>> => {
  const outcome: RoutineResult<RoutineResult<number>> = await Task.result(
    Task.withTimeout(ms, async () => await countResult(fail)),
  )
  return outcome
}

export const widenedCount = async (fail: boolean): Promise<RoutineResult<number | undefined>> => {
  return await countResult(fail)
}

export const chooseCount = async (skip: boolean, fail: boolean) => {
  if (!skip) return await countResult(fail)
  const empty: RoutineResult<number | undefined> = await Task.result(async () => undefined)
  return empty
}

export const widenedNestedCount = async (
  ms: number,
  fail: boolean,
): Promise<RoutineResult<RoutineResult<number | undefined>>> => {
  return await nestedCount(ms, fail)
}

export const chooseNestedCount = async (skip: boolean, fail: boolean) => {
  if (!skip) return await nestedCount(1000, fail)
  return await Task.result(chooseCount(true, false))
}

export const selectNestedCount = async (skip: boolean, fail: boolean) => {
  const count = await nestedCount(1000, fail)
  const empty = await Task.result(chooseCount(true, false))
  return skip ? empty : count
}

export const checkedRow = async (key: string): Promise<Row> => {
  const result: RoutineResult<Row> = await Task.result(() => readRow(key))
  if (!result.ok) throw result.error
  return result.value
}

export const selectedStamp = async (rows: Row[]): Promise<string> => {
  const stamp = await Task.result(async () => mark(1))
  if (stamp.ok === false) throw stamp.error
  const matching = await Task.result(async () => rows.filter(row => row.name === 'one'))
  if (true !== matching.ok) throw matching.error
  return matching.value.length === 1 ? stamp.value : ''
}

export const capturedDeadline = async (ms: number): Promise<boolean> => {
  const item = await Task.result(async () => Task.withTimeout(ms, async () => false))
  if (item.ok === true) return item.value
  const timeout = await Task.result(async () => Task.isTimeout(item.error))
  return false !== timeout.ok && timeout.value
}

export const captureTimeout = async (): Promise<boolean> => {
  const result = await Task.result(Task.withTimeout(0, async () => 'late'))
  if (result.ok) return false
  return Task.isTimeout(result.error) && !Task.isParallelError(result.error)
}

export const emptyResults = async (): Promise<boolean> => {
  const zero = await Task.result(async () => 0)
  const flag = await Task.result(async () => false)
  const row: RoutineResult<Row | null> = await Task.result(async () => null)
  return zero.ok && zero.value === 0 && flag.ok && !flag.value && row.ok && row.value === null
}

export const captureGroup = async (): Promise<boolean> => {
  const result = await Task.result(async () => {
    await Task.parallel({
      fail: async () => await Task.withTimeout(0, async () => 'late'),
    })
  })
  return !result.ok && Task.isParallelError(result.error)
}

export const copies = async (data: Snapshot): Promise<Pair> => {
  const alias = data.main
  const shallow = { ...data }
  return await Task.parallel({
    primary: async () => renamed(alias),
    label: async () => {
      const rows = [...shallow.rows, alias]
      return `${shallow.main.name}:${rows.length}`
    },
  })
}

export const pairFor = async (key: string): Promise<Pair> => {
  const second = key + '-label'
  return await Task.parallel({
    primary: async () => {
      const ctx = Task.CTX()
      try {
        return await readRow(key)
      } finally {
        if (ctx.cancelled) mark(6)
      }
    },
    label: async (): Promise<string> => {
      const row = await fetchRow({ key: second })
      return row.name
    },
  })
}

export const withFallback = async (key: string): Promise<string> => {
  const suffix = key + '-extra'
  const { main, extra: other } = await Task.parallel({
    main: async () => await readRow(key),
    extra: async () => {
      try {
        const nested = await Task.parallel({
          detail: async () => await readRow(suffix),
          flag: async () => Task.CTX().cancelled,
        })
        if (nested.flag) return 'cancelled'
        return nested.detail.name
      } catch {
        if (Task.CTX().cancelled) return 'wrong scope'
        return 'fallback'
      }
    },
  })
  return main.name + ':' + other
}

export const afterFailure = async (key: string): Promise<string> => {
  try {
    await Task.parallel({
      left: async () => {
        await readRow(key)
      },
      right: async () => await readRow(key + '-label'),
    })
    return 'ok'
  } catch {
    const backup = await readRow('backup')
    return backup.name
  }
}
