import { defineQuery } from '@vue-go/runtime/data'
import { Routine as Task } from '@vue-go/runtime/async'

export interface Input { key: string }
export interface Item { name: string }
export const lookup = defineQuery<Input, Item>('/api/item')

const read = async (key: string) => await lookup({ key })

export async function resolveName(key: string): Promise<string> {
  const ctx = Task.CTX()
  const first = await read(key)
  if (ctx.cancelled) return 'cancelled'
  const second = await read(first.name)
  return first.name + ':' + second.name
}

export async function check(): Promise<boolean> {
  return Task.CTX().cancelled
}

export const ping = async (): Promise<void> => {
  if (Task.CTX().cancelled) return
  await check()
}

export async function warm(): Promise<void> {
  await ping()
  await lookup({ key: 'warm' })
}

export async function optional(key: string) {
  try {
    return await read(key)
  } catch {
    return null
  }
}

export async function recover(key: string): Promise<string> {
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

export async function retry(key: string): Promise<string> {
  try {
    return await recover(key)
  } catch (error) {
    try {
      return await resolveName('backup')
    } catch (other) {
      throw error
    }
  }
}

export async function resume(key: string): Promise<number> {
  try {
    await read(key)
    if (key === 'zero') return 0
  } catch {
    await read('resumed')
  }
  return 42
}

export async function recoverVoid(key: string): Promise<void> {
  try {
    await read(key)
  } catch {
    return
  }
  await warm()
}
