import { defineQuery } from '@go-ssr/runtime/data'
import { Routine } from '@go-ssr/runtime/async'
import { formatUTC as mark } from '@go-ssr/runtime/format'

export type Request = {
  key: string
}

export type Response = {
  value: string
}

export const get = defineQuery<Request, Response>('/api/item')

// The tests trace this paired synchronous helper on both targets. The
// numbers identify the inner finalizer, catch return and outer finalizer.
export const nested = async (key: string): Promise<string> => {
  try {
    try {
      const item = await get({ key })
      if (key === 'early') return item.value
    } finally {
      mark(1)
    }

    const next = await get({ key: 'next' })
    return next.value
  } catch (error) {
    if (key === 'fail') throw error
    if (key === 'retry') {
      const fallback = await get({ key: 'fail' })
      return fallback.value
    }
    return mark(2)
  } finally {
    const cancelled = Routine.CTX().cancelled
    if (cancelled) {
      mark(4)
    } else {
      mark(3)
    }
  }
}

export const cleanupVoid = async (key: string): Promise<void> => {
  try {
    if (key === 'early') return
    await get({ key })
  } finally {
    mark(5)
  }

  await get({ key: 'last' })
}
