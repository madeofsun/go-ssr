import { defineQuery } from '@go-ssr/runtime/data'
import { Routine as Task } from '@go-ssr/runtime/async'

export type Input = {
  key: string
}

export type Item = {
  name: string
}

export const lookup = defineQuery<Input, Item>('/api/item')

const read = async (key: string) => await lookup({ key })

export const resolveName = async (key: string): Promise<string> => {
  const ctx = Task.CTX()
  const first = await read(key)
  if (ctx.cancelled) return 'cancelled'
  const second = await read(first.name)
  return first.name + ':' + second.name
}

export const check = async (): Promise<boolean> => {
  return Task.CTX().cancelled
}

export const ping = async (): Promise<void> => {
  if (Task.CTX().cancelled) return
  await check()
}

export const warm = async (): Promise<void> => {
  await ping()
  await lookup({ key: 'warm' })
}

export const optional = async (key: string) => {
  try {
    return await read(key)
  } catch {
    return null
  }
}

export const recover = async (key: string): Promise<string> => {
  try {
    const item = await read(key)
    return item.name
  } catch (error: unknown) {
    if (Task.isCancelled(error)) return 'aborted'
    const timedOut = Task.isTimeout(error)
    if (timedOut) return 'late'
    throw error
  }
}

export const retry = async (key: string): Promise<string> => {
  try {
    return await recover(key)
  } catch (error) {
    try {
      return await resolveName('backup')
    } catch {
      throw error
    }
  }
}

export const resume = async (key: string): Promise<number> => {
  try {
    await read(key)
    if (key === 'zero') return 0
  } catch {
    await read('resumed')
  }
  return 42
}

export const recoverVoid = async (key: string): Promise<void> => {
  try {
    await read(key)
  } catch {
    return
  }

  await warm()
}
