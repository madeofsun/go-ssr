import { Routine as Task } from '@vue-go/runtime/async'
import { defineQuery } from '@vue-go/runtime/data'
import { formatUTC as mark } from '@vue-go/runtime/format'

export interface TimerKey { key: string }
export interface TimerRow { name: string }
export const fetchTimedRow = defineQuery<TimerKey, TimerRow>('/api/item')

export const delay = async (ms: number) => await Task.sleep(ms)

export async function bounded(ms: number, key: string): Promise<TimerRow | null> {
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

export async function timedDelay(ms: number): Promise<void> {
  return await Task.withTimeout(20, async () => {
    try {
      await delay(ms)
    } catch {
      return
    }
  })
}

export async function partial(ms: number): Promise<string> {
  const { main, extra } = await Task.parallel({
    main: async () => {
      await Task.sleep(ms + 5)
      return 'main'
    },
    extra: async () => {
      try {
        const label = await Task.withTimeout((ms), async () => {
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

export async function groupDeadline(): Promise<void> {
  await Task.withTimeout(10, async () => {
    await Task.parallel({
      left: async () => await Task.sleep(500),
      right: async () => await Task.withTimeout(100, async () => await delay(300)),
    })
  })
}
