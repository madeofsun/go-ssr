// The implementation lives on the callable itself. No registry or ambient
// "current" scope is shared by overlapping requests.
const implementation = Symbol('compiled loader')
const signal = Symbol('routine signal')

export function bindLoader(body, entry = async () => {
  throw new TypeError('Start a shared loader with Routine.run(context, loader, ...args)')
}) {
  Object.defineProperty(entry, implementation, { value: body })
  return entry
}

function createContext({ signal: parent } = {}) {
  const owner = new AbortController()
  const active = parent ? AbortSignal.any([parent, owner.signal]) : owner.signal
  return Object.freeze({
    [signal]: active,
    get cancelled() { return active.aborted },
    cancel() { owner.abort() },
  })
}

async function run(ctx, loader, ...args) {
  const active = ctx?.[signal]
  if (!active) throw new TypeError('Expected a context from Routine.createContext()')
  if (!loader?.[implementation]) {
    throw new TypeError('Expected a compiled *.go.ts loader. Enable vueGoBoundaries() in Vite.')
  }
  active.throwIfAborted()
  const result = await loader[implementation](ctx, ...args)
  // A transport may have completed while cancellation was in flight.
  active.throwIfAborted()
  return result
}

// Keep the iteration 8 browser query API. Compiled calls always get their
// signal from the enclosing routine, never from a user-supplied argument.
export function bindQuery(load) {
  return bindLoader((ctx, params) => load(params, ctx[signal]), load)
}

export const Routine = Object.freeze({
  createContext,
  run,
  isCancelled(error) { return error?.name === 'AbortError' },
  isTimeout(error) { return error?.name === 'TimeoutError' },
  CTX() { throw new Error('Routine.CTX() is only available in a compiled shared loader') },
})
