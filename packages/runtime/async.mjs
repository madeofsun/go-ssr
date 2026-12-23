// The implementation lives on the callable itself. No registry or ambient
// "current" scope is shared by overlapping requests.
const implementation = Symbol('compiled loader')
const signal = Symbol('routine signal')

export function bindLoader(
  body,
  entry = async () => {
    throw new TypeError('Start a shared loader with Routine.run(context, loader, ...args)')
  },
) {
  Object.defineProperty(entry, implementation, { value: body })
  return entry
}

function createContext({ signal: parent, app } = {}) {
  return makeContext(parent, new AbortController(), app)
}

function makeContext(parent, owner, app) {
  const active = parent ? AbortSignal.any([parent, owner.signal]) : owner.signal
  return Object.freeze({
    [signal]: active,
    app,
    get cancelled() {
      return active.aborted
    },
    cancel() {
      owner.abort()
    },
  })
}

function timerSignal(ctx, ms) {
  const active = ctx?.[signal]
  if (!active) throw new TypeError('Routine timers require a compiled shared loader')
  active.throwIfAborted()
  if (!Number.isInteger(ms) || ms < 0 || ms > 2147483647) {
    throw new RangeError('Expected integer milliseconds from 0 to 2147483647')
  }
  return active
}

async function sleep(ctx, ms) {
  const active = timerSignal(ctx, ms)
  if (ms === 0) return

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      active.removeEventListener('abort', abort)
      resolve()
    }, ms)

    function abort() {
      clearTimeout(timer)
      reject(active.reason)
    }

    active.addEventListener('abort', abort, { once: true })
  })
  active.throwIfAborted()
}

async function withTimeout(parent, ms, task) {
  const active = timerSignal(parent, ms)
  const timeout = () => new DOMException('Routine deadline exceeded', 'TimeoutError')
  if (ms === 0) throw timeout()

  const owner = new AbortController()
  const child = makeContext(active, owner, parent.app)
  const timer = setTimeout(() => owner.abort(timeout()), ms)
  child[signal].addEventListener('abort', () => clearTimeout(timer), { once: true })

  try {
    // Keep ownership until the callback has finished, even if it ignores
    // the signal. A late value or transport error cannot hide cancellation.
    return await task(child)
  } finally {
    const reason = child[signal].reason
    child.cancel()
    // oxlint-disable-next-line no-unsafe-finally -- Cancellation takes precedence over the task result or error.
    if (reason !== undefined) throw reason
  }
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

// The compiler supplies the parent and adds a hidden child parameter to
// every callback. Keep each group's cancellation state local to this call.
async function parallel(parent, tasks) {
  const active = parent?.[signal]
  if (!active) throw new TypeError('Routine.parallel() requires a compiled shared loader')
  active.throwIfAborted()

  const child = createContext({ signal: active, app: parent.app })
  let failed = false,
    failure

  try {
    // Each wrapper settles successfully so Promise.all joins even siblings
    // that take time to stop. Entries keep input order across completion races.
    const entries = await Promise.all(
      Object.entries(tasks).map(async ([name, task]) => {
        try {
          return [name, await task(child)]
        } catch (error) {
          if (!failed) {
            failed = true
            failure = error
            child.cancel()
          }
        }
      }),
    )
    if (failed) throw failure
    active.throwIfAborted()
    return Object.fromEntries(entries)
  } finally {
    child.cancel()
  }
}

// Keep the iteration 8 browser query API. Compiled calls always get their
// signal from the enclosing routine, never from a user-supplied argument.
export function bindQuery(load) {
  return bindLoader((ctx, params) => load(params, ctx[signal]), load)
}

export const Routine = Object.freeze({
  createContext,
  run,
  parallel,
  sleep,
  withTimeout,
  isCancelled(error) {
    return error?.name === 'AbortError'
  },
  isTimeout(error) {
    return error?.name === 'TimeoutError'
  },
  CTX() {
    throw new Error('Routine.CTX() is only available in a compiled shared loader')
  },
})
