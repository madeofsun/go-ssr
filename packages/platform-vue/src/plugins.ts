import { inject, type InjectionKey } from 'vue'
import type { RequestStrategy } from '@go-ssr/runtime/data'
import type { Pinia } from 'pinia'

import type { PluginServices } from './index.js'

type PublicState = Record<string, unknown>
type Services = Readonly<PluginServices>
type Collector = () => unknown | Promise<unknown>

export type PluginContext = {
  readonly ssr: boolean
  readonly signal: AbortSignal
  readonly pinia: Pinia
  readonly injections: Services
  setRequestStrategy(strategy: RequestStrategy): void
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

export const getInjections = () => {
  const services = inject(servicesKey)
  if (!services) throw new Error('getInjections requires an app created with defineApp')
  return services
}

type Registration = {
  file: string
  name: string
  plugin: Plugin
}

type PluginPlan = Registration[]

const basename = (file: string) => file.split('/').at(-1)!
const fileName = (file: string) => basename(file).replace(/(?:\.go\.ts|\.ts|\.go)$/, '')
const compare = (a: string, b: string) => {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

const compareFiles = (a: string, b: string) => {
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
  const remaining = [...pending]
  while (remaining.length) {
    const index = remaining.findIndex(entry => (entry.plugin.dependsOn ?? []).every(name => complete.has(name)))
    if (index < 0) throw new Error(`Plugin dependency cycle blocks ${remaining.map(entry => entry.name).join(', ')}`)
    complete.add(remaining.splice(index, 1)[0].name)
  }
  return pending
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

type RunOptions = Pick<PluginContext, 'ssr' | 'pinia'> & {
  signal: AbortSignal | undefined
  seed?: PublicState
}

export const runPlugins = async (plan: PluginPlan, { ssr, signal: parent, pinia, seed }: RunOptions) => {
  const controller = new AbortController()
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal
  signal.throwIfAborted()

  let strategy: RequestStrategy | undefined
  const provided: Record<string, unknown> = Object.create(null)
  const providers = new Map<string, string>()
  const hydration = new Map<string, RegisteredValue>()

  const pending = [...plan]
  const complete = new Set<string>()
  const running = new Set<Promise<void>>()

  const start = async ({ name, plugin }: Registration) => {
    const injections: Services = Object.freeze(Object.assign(Object.create(null), provided))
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
        injections,
        setRequestStrategy(next) {
          if (strategy) throw new Error('Duplicate request strategy')
          strategy = next
        },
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
      complete.add(name)
    } catch (error) {
      // Another plugin may be waiting for cancellation before the scheduler can resume.
      signal.throwIfAborted()
      const failure = new Error(
        `Plugin ${JSON.stringify(name)} failed during setup: ${error instanceof Error ? error.message : 'unknown error'}`,
        { cause: error },
      )
      controller.abort(failure)
      throw failure
    }
  }

  try {
    while (pending.length || running.size) {
      signal.throwIfAborted()
      const index = pending.findIndex(entry => (entry.plugin.dependsOn ?? []).every(name => complete.has(name)))
      if (index < 0) {
        await Promise.race(running)
        continue
      }
      const [entry] = pending.splice(index, 1)
      const task = start(entry)
      if (!entry.plugin.parallel) {
        await task
        continue
      }
      running.add(task)
      // Leave failures in the set until the scheduler observes them.
      void task.then(
        () => running.delete(task),
        () => {},
      )
    }
    signal.throwIfAborted()
  } finally {
    await Promise.allSettled(running)
  }

  const collectState = async (): Promise<PublicState> => {
    const state: PublicState = Object.create(null)
    for (const [key, { plugin, collect }] of hydration) {
      signal.throwIfAborted()
      try {
        state[key] = await collect()
      } catch (error) {
        throw new Error(`Plugin ${JSON.stringify(plugin)} failed to collect hydration key ${JSON.stringify(key)}`, {
          cause: error,
        })
      }
    }
    signal.throwIfAborted()
    return state
  }

  const services: Services = Object.freeze(Object.assign(Object.create(null), provided))
  return { services, collectState, strategy }
}
