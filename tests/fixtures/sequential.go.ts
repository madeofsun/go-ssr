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
