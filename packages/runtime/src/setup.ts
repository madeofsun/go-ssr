import { currentStrategy } from './data.js'
import type { UseQueryReturn } from '@pinia/colada'
import {
  type App,
  type InjectionKey,
  computed,
  getCurrentInstance,
  inject,
  provide,
  shallowRef,
  ssrContextKey,
  onErrorCaptured,
  onScopeDispose,
} from 'vue'
import { Routine } from './async.js'
import { publicError, type PublicError } from './errors.js'

type Frame = {
  path: string
  next: number
  values: Record<string, unknown>
}

const scope: InjectionKey<Frame> = Symbol('Vue Go async setup')
const disposed = Symbol('disposed async setup')
const guardedRoots = new WeakSet()

// Suspense reports setup rejections even after unmount. Vue starts error
// capture at the parent, so the async child cannot catch its own disposal.
const guardDisposal = () => {
  const { root } = getCurrentInstance()!
  if (guardedRoots.has(root)) return
  onErrorCaptured((error: unknown) => {
    if (error === disposed) return false
  }, root)
  guardedRoots.add(root)
}

// Install for each application. Copy the top level so that consuming a
// hydration value never changes a caller's snapshot or another app.
export const provideSetup = (app: App, initial: Record<string, unknown> = {}) => {
  app.provide(scope, { path: '', next: 0, values: { ...initial } })
}

// Allocate instance paths synchronously so completion order cannot affect
// the keys used by async children and error boundaries during hydration.
const setupFrame = (component: string) => {
  const parent = inject(scope, null)
  const path = parent ? parent.path + '/' + parent.next++ + '@' + component : ''
  const values = parent?.values ?? {}
  const frame = { path, next: 0, values }
  provide(scope, frame)
  return frame
}

export const useErrorBoundary = (report?: (error: unknown) => void) => {
  const frame = setupFrame('ErrorBoundary')
  const key = frame.path + ':!error'
  const error = shallowRef(frame.values[key] as PublicError | undefined)
  delete frame.values[key]

  onErrorCaptured((cause: unknown) => {
    if (cause === disposed) return false
    if (error.value) return

    frame.next = 0
    error.value = publicError(cause)
    report?.(cause)
    return false
  })

  const clearBoundaryError = () => {
    if (!error.value) return
    const prefix = frame.path + '/'
    for (const key of Object.keys(frame.values)) {
      if (key.startsWith(prefix)) delete frame.values[key]
    }
    frame.next = 0
    error.value = undefined
  }

  return { error, clearBoundaryError }
}

type QueryContext = { pendingQueries?: Record<string, true> }

const setupQueries = ({ path, values }: Frame) => {
  const server = inject<QueryContext | null>(ssrContextKey, null)
  let index = 0
  const replay = shallowRef(true)

  const query = <T, E, I extends T | undefined>(live: UseQueryReturn<T, E, I>) => {
    const key = path + ':?' + index++
    if (server && live.status.value === 'pending') {
      server.pendingQueries ??= {}
      server.pendingQueries[key] = true
    }
    if (values[key] !== true) return live
    delete values[key]

    // Only this component's setup saw a pending query. Other components
    // may already have read the settled value from the same cache entry.
    return {
      ...live,
      data: computed(() => (replay.value ? undefined : live.data.value)),
      error: computed(() => (replay.value ? null : live.error.value)),
      status: computed(() => (replay.value ? 'pending' : live.status.value)),
      isPending: computed(() => replay.value || live.isPending.value),
      isLoading: computed(() => !replay.value && live.isLoading.value),
      asyncStatus: computed(() => (replay.value ? 'idle' : live.asyncStatus.value)),
    }
  }

  return {
    query,
    finishQueries() {
      replay.value = false
    },
  }
}

export const useSetup = (component: string) => {
  guardDisposal()
  const frame = setupFrame(component)
  const { path, values } = frame
  const app = getCurrentInstance()?.appContext.app
  const ctx = Routine.createContext({
    app: {
      strategy: currentStrategy(),
      injections: app?.config.globalProperties.$injections,
      runWithContext: app?.runWithContext,
    },
  })
  onScopeDispose(() => ctx.cancel())

  const load = async <Args extends unknown[], T>(
    binding: string,
    loader: (...args: Args) => Promise<T>,
    ...args: Args
  ): Promise<T> => {
    const key = path + ':' + binding
    if (Object.hasOwn(values, key)) {
      const result = values[key]
      delete values[key]
      return result as T
    }

    try {
      return await Routine.run(ctx, loader, ...args)
    } catch (error) {
      if (ctx.cancelled && Routine.isCancelled(error)) throw disposed
      throw error
    }
  }
  return Object.assign(load, setupQueries(frame))
}
