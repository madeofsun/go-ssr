import { Routine as Task } from '@go-ssr/runtime/async'
import { defineQuery } from '@go-ssr/runtime/data'
import { formatUTC as mark } from '@go-ssr/runtime/format'

export type TimerKey = {
  key: string
}

export type TimerRow = {
  name: string
}

export const fetchTimedRow = defineQuery<TimerKey, TimerRow>('/api/item')

export const delay = async (ms: number) => await Task.sleep(ms)

export const bounded = async (ms: number, key: string): Promise<TimerRow | null> => {
  try {
    return await Task.withTimeout(ms, async (): Promise<TimerRow> => {
      const ctx = Task.CTX()
      try {
        return await fetchTimedRow({ key })
      } finally {
        if (ctx.cancelled) mark(7)
      }
    })
  } catch (error) {
    if (Task.isTimeout(error)) return null
    throw error
  }
}

export const timedDelay = async (ms: number): Promise<void> => {
  return await Task.withTimeout(20, async () => {
    try {
      await delay(ms)
    } catch {
      return
    }
  })
}

export const partial = async (ms: number): Promise<string> => {
  const { main, extra } = await Task.parallel({
    main: async () => {
      await Task.sleep(ms + 5)
      return 'main'
    },
    extra: async () => {
      try {
        const label = await Task.withTimeout(ms, async () => {
          await delay(50)
          return 'extra'
        })
        return label
      } catch (error) {
        if (Task.isTimeout(error)) return 'fallback'
        throw error
      }
    },
  })
  return main + ':' + extra
}

export const groupDeadline = async (): Promise<void> => {
  await Task.withTimeout(10, async () => {
    await Task.parallel({
      left: async () => await Task.sleep(500),
      right: async () => await Task.withTimeout(100, async () => await delay(300)),
    })
  })
}
