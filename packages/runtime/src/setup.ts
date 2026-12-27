import {
  type App,
  type InjectionKey,
  getCurrentInstance,
  inject,
  provide,
  shallowRef,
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

export const useErrorBoundary = () => {
  const frame = setupFrame('ErrorBoundary')
  const key = frame.path + ':!error'
  const error = shallowRef(frame.values[key] as PublicError | undefined)
  delete frame.values[key]

  onErrorCaptured((cause: unknown) => {
    if (cause === disposed) return false
    if (error.value) return

    frame.next = 0
    error.value = publicError(cause)
    return false
  })

  const retry = () => {
    if (!error.value) return
    const prefix = frame.path + '/'
    for (const key of Object.keys(frame.values)) {
      if (key.startsWith(prefix)) delete frame.values[key]
    }
    frame.next = 0
    error.value = undefined
  }

  return { error, retry }
}

export const useSetup = (component: string) => {
  guardDisposal()
  const { path, values } = setupFrame(component)
  const ctx = Routine.createContext()
  onScopeDispose(() => ctx.cancel())

  return async <Args extends unknown[], T>(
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
}
