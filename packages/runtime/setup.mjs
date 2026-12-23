import { getCurrentInstance, inject, provide, onErrorCaptured, onScopeDispose } from 'vue'
import { Routine } from './async.mjs'

const scope = Symbol('Vue Go async setup')
const disposed = Symbol('disposed async setup')
const guardedRoots = new WeakSet()

// Suspense reports setup rejections even after unmount. Vue starts error
// capture at the parent, so the async child cannot catch its own disposal.
function guardDisposal() {
  const { root } = getCurrentInstance()
  if (guardedRoots.has(root)) return
  onErrorCaptured(error => {
    if (error === disposed) return false
  }, root)
  guardedRoots.add(root)
}

// Install for each application. Copy the top level so that consuming a
// hydration value never changes a caller's snapshot or another app.
export function provideSetup(app, initial = {}) {
  app.provide(scope, { path: '', next: 0, values: { ...initial } })
}

// Allocate instance paths synchronously so completion order cannot affect
// the keys used by async children and error boundaries during hydration.
function setupFrame(component) {
  const parent = inject(scope, null)
  const path = parent ? parent.path + '/' + parent.next++ + '@' + component : ''
  const values = parent?.values ?? {}
  const frame = { path, next: 0, values }
  provide(scope, frame)
  return frame
}

// Wrap the actual Vue onErrorCaptured callback. A server-side failure
// selects the same fallback before the first render, without a new request.
export function captureSetup(component, failed, handle) {
  const frame = setupFrame(component)
  const key = frame.path + ':!failed'
  if (frame.values[key] === true) {
    delete frame.values[key]
    failed.value = true
  }

  return error => {
    if (error === disposed) return false
    // Let the next ancestor handle an error in the fallback itself.
    if (!failed.value) return handle()
  }
}

export function useSetup(component) {
  guardDisposal()
  const { path, values } = setupFrame(component)
  const ctx = Routine.createContext()
  onScopeDispose(() => ctx.cancel())

  return async (binding, loader, ...args) => {
    const key = path + ':' + binding
    if (Object.hasOwn(values, key)) {
      const result = values[key]
      delete values[key]
      return result
    }

    try {
      return await Routine.run(ctx, loader, ...args)
    } catch (error) {
      if (ctx.cancelled && error?.name === 'AbortError') throw disposed
      throw error
    }
  }
}
