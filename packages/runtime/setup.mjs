import { inject, provide, onErrorCaptured, onScopeDispose } from 'vue'
import { Routine } from './async.mjs'

const scope = Symbol('Vue Go async setup')
const disposed = Symbol('disposed async setup')

// Vue reports rejected setup promises even after unmount. Catch only our
// own cancellation signal, leaving application and transport errors alone.
export function useSetupBoundary() {
  onErrorCaptured(error => {
    if (error === disposed) return false
  })
}

// Install for each application. Copy the top level so that consuming a
// hydration value never changes a caller's snapshot or another app.
export function provideSetup(app, initial = {}) {
  app.provide(scope, { path: '', next: 0, values: { ...initial } })
}

// Inserted once per async component, before its first await. Allocate the
// instance path synchronously so sibling completion order cannot affect it.
export function useSetup(component) {
  const parent = inject(scope, null)
  const path = parent ? parent.path + '/' + parent.next++ + '@' + component : ''
  const values = parent?.values ?? {}
  provide(scope, { path, next: 0, values })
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
