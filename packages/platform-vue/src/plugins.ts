import { inject, type InjectionKey } from 'vue'
import type { Pinia } from 'pinia'

import type { PluginServices } from './index.js'

type PublicState = Record<string, unknown>
type Services = Readonly<PluginServices>
type Collector = () => unknown | Promise<unknown>

export type PluginContext = {
  readonly ssr: boolean
  readonly signal: AbortSignal | undefined
  readonly pinia: Pinia
  readonly services: Services
  read<T>(key: string): T | undefined
  publish(key: string, value: unknown): void
  afterRender(key: string, collect: Collector): void
}

type PluginResult = void | { provide: Record<string, unknown> }

export type Plugin<Result extends PluginResult = PluginResult> = {
  name?: string
  parallel?: boolean
  dependsOn?: readonly string[]
  setup: (ctx: PluginContext) => Result | Promise<Result>
}

export const definePlugin = <Result extends PluginResult>(plugin: Plugin<Result>): Plugin<Result> => plugin

export const servicesKey: InjectionKey<Services> = Symbol('go-ssr plugin services')

export const usePluginServices = () => {
  const services = inject(servicesKey)
  if (!services) throw new Error('usePluginServices requires an app created with defineApp')
  return services
}

type Registration = {
  file: string
  name: string
  plugin: Plugin
}

type PluginPlan = Registration[][]

const basename = (file: string) => file.split('/').at(-1)!
const fileName = (file: string) => basename(file).replace(/(?:\.go\.ts|\.ts|\.go)$/, '')
const prefix = (file: string) => /^\d+/.exec(basename(file))?.[0].replace(/^0+(?=\d)/, '')
const compare = (a: string, b: string) => {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

const compareFiles = (a: string, b: string) => {
  const first = prefix(a)
  const second = prefix(b)
  if (first === undefined || second === undefined) {
    if (first !== second) return first === undefined ? 1 : -1
  } else {
    const difference = first.length - second.length || compare(first, second)
    if (difference) return difference
  }
  return compare(fileName(a), fileName(b)) || compare(a, b)
}

export const planPlugins = (plugins: Record<string, Plugin>): PluginPlan => {
  const pending = Object.keys(plugins)
    .sort(compareFiles)
    .map(file => {
      const plugin = plugins[file]
      return { file, plugin, name: plugin.name ?? fileName(file) }
    })
  const registered = new Map<string, string>()
  for (const { file, name } of pending) {
    const previous = registered.get(name)
    if (previous !== undefined)
      throw new Error(`Duplicate plugin name ${JSON.stringify(name)} in ${previous} and ${file}`)
    if (!name) throw new Error(`Missing plugin name in ${file}`)
    registered.set(name, file)
  }

  for (const { name, plugin } of pending) {
    for (const dependency of plugin.dependsOn ?? []) {
      if (!registered.has(dependency)) {
        throw new Error(`Plugin ${JSON.stringify(name)} depends on missing plugin ${JSON.stringify(dependency)}`)
      }
    }
  }

  const complete = new Set<string>()
  const plan: PluginPlan = []
  while (pending.length) {
    const batch: Registration[] = []
    for (const entry of pending) {
      if (!(entry.plugin.dependsOn ?? []).every(dependency => complete.has(dependency))) continue
      if (!entry.plugin.parallel && batch.length) break
      batch.push(entry)
      if (!entry.plugin.parallel) break
    }
    if (!batch.length) throw new Error(`Plugin dependency cycle blocks ${pending.map(entry => entry.name).join(', ')}`)

    plan.push(batch)
    for (const entry of batch) complete.add(entry.name)
    for (let index = pending.length - 1; index >= 0; index--) {
      if (complete.has(pending[index].name)) pending.splice(index, 1)
    }
  }
  return plan
}

type RegisteredValue = {
  plugin: string
  collect: Collector
}

const snapshot = (key: string, value: unknown) => {
  const json = JSON.stringify(value)
  if (json === undefined) throw new Error(`Hydration key ${JSON.stringify(key)} requires a JSON value`)
  return JSON.parse(json) as unknown
}

type RunOptions = Pick<PluginContext, 'ssr' | 'signal' | 'pinia'> & { seed?: PublicState }

export const runPlugins = async (plan: PluginPlan, { ssr, signal, pinia, seed }: RunOptions) => {
  const provided: Record<string, unknown> = Object.create(null)
  const providers = new Map<string, string>()
  const hydration = new Map<string, RegisteredValue>()
  signal?.throwIfAborted()

  for (const batch of plan) {
    const services: Services = Object.freeze(Object.assign(Object.create(null), provided))
    const results = await Promise.allSettled(
      batch.map(async ({ name, plugin }) => {
        const state = new Map<string, RegisteredValue>()
        const register = (key: string, collect: Collector) => {
          if (!key) throw new Error('Missing hydration key')
          if (state.has(key)) throw new Error(`Duplicate hydration key ${JSON.stringify(key)}`)
          state.set(key, { plugin: name, collect })
        }
        try {
          const result = await plugin.setup({
            ssr,
            signal,
            pinia,
            services,
            read: <T>(key: string) => (seed && Object.hasOwn(seed, key) ? (seed[key] as T) : undefined),
            publish(key, value) {
              if (!ssr) return
              const selected = snapshot(key, value)
              register(key, () => selected)
            },
            afterRender(key, collect) {
              if (ssr) register(key, async () => snapshot(key, await collect()))
            },
          })
          return { name, result, state }
        } catch (error) {
          throw new Error(`Plugin ${JSON.stringify(name)} failed during setup`, { cause: error })
        }
      }),
    )
    signal?.throwIfAborted()

    for (const settled of results) {
      if (settled.status === 'rejected') throw settled.reason
      const { name, result, state } = settled.value
      for (const [key, value] of Object.entries(result?.provide ?? {})) {
        const previous = providers.get(key)
        if (previous !== undefined) {
          throw new Error(`Duplicate plugin service ${JSON.stringify(key)} from ${previous} and ${name}`)
        }
        providers.set(key, name)
        provided[key] = value
      }
      for (const [key, value] of state) {
        const previous = hydration.get(key)
        if (previous)
          throw new Error(`Duplicate hydration key ${JSON.stringify(key)} from ${previous.plugin} and ${name}`)
        hydration.set(key, value)
      }
    }
  }

  const collectState = async (): Promise<PublicState> => {
    const state: PublicState = Object.create(null)
    for (const [key, { plugin, collect }] of hydration) {
      signal?.throwIfAborted()
      try {
        state[key] = await collect()
      } catch (error) {
        throw new Error(`Plugin ${JSON.stringify(plugin)} failed to collect hydration key ${JSON.stringify(key)}`, {
          cause: error,
        })
      }
    }
    signal?.throwIfAborted()
    return state
  }

  const services: Services = Object.freeze(Object.assign(Object.create(null), provided))
  return { services, collectState }
}
