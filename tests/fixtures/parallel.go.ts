import { defineQuery } from '@go-ssr/runtime/data'
import { Routine as Task } from '@go-ssr/runtime/async'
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
