export type RoutineContext = {
  readonly cancelled: boolean
}

export type RoutineController = {
  cancel(): void
} & RoutineContext

type Context = RoutineController & {
  readonly [signal]: AbortSignal
  readonly app?: object
}

type Loader<Args extends unknown[], T> = (...args: Args) => Promise<T>
export type CompiledLoader<Args extends unknown[], T> = (ctx: Context, ...args: Args) => Promise<T>

// The implementation lives on the callable itself. No registry or ambient
// "current" scope is shared by overlapping requests.
const implementation = Symbol('compiled loader')
const signal = Symbol('routine signal')

export const bindLoader = <Args extends unknown[], T>(
  body: CompiledLoader<Args, T>,
  entry: Loader<Args, T> = async () => {
    throw new TypeError('Start a shared loader with Routine.run(context, loader, ...args)')
  },
) => {
  Object.defineProperty(entry, implementation, { value: body })
  return entry
}

type ContextOptions = {
  signal?: AbortSignal
  app?: object
}

const createContext = ({ signal: parent, app }: ContextOptions = {}): RoutineController => {
  return makeContext(parent, new AbortController(), app)
}

const makeContext = (parent: AbortSignal | undefined, owner: AbortController, app?: object): Context => {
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

// Match the signed 32-bit delay accepted by browser timers and the Go runtime.
const maxTimerMs = 2 ** 31 - 1

const timerSignal = (ctx: Context, ms: number) => {
  const active = ctx?.[signal]
  if (!active) throw new TypeError('Routine timers require a compiled shared loader')
  active.throwIfAborted()
  if (!Number.isInteger(ms) || ms < 0 || ms > maxTimerMs) {
    throw new RangeError(`Expected integer milliseconds from 0 to ${maxTimerMs}`)
  }
  return active
}

const sleep = async (ctx: Context, ms: number) => {
  const active = timerSignal(ctx, ms)
  if (ms === 0) return

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      active.removeEventListener('abort', abort)
      resolve()
    }, ms)

    const abort = () => {
      clearTimeout(timer)
      reject(active.reason)
    }

    active.addEventListener('abort', abort, { once: true })
  })
  active.throwIfAborted()
}

const withTimeout = async <T>(parent: Context, ms: number, task: (child: Context) => Promise<T>) => {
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

const run = async <Args extends unknown[], T>(
  controller: RoutineController,
  loader: Loader<Args, T> & { [implementation]?: CompiledLoader<Args, T> },
  ...args: Args
): Promise<T> => {
  const ctx = controller as Context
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
const parallel = async (parent: Context, tasks: Record<string, (child: RoutineController) => Promise<unknown>>) => {
  const active = parent?.[signal]
  if (!active) throw new TypeError('Routine.parallel() requires a compiled shared loader')
  active.throwIfAborted()

  const child = createContext({ signal: active, app: parent.app })
  let failed = false
  let failure: unknown

  try {
    // Each wrapper settles successfully so Promise.all joins even siblings
    // that take time to stop. Entries keep input order across completion races.
    const entries = await Promise.all(
      Object.entries(tasks).map(async ([name, task]) => {
        try {
          return [name, await task(child)] as const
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
    return Object.fromEntries(entries.filter(entry => entry !== undefined))
  } finally {
    child.cancel()
  }
}

type QueryEntry = { readonly pending: object | null }

type QueryCache<T> = {
  refresh(entry: QueryEntry): Promise<T>
  fetch(entry: QueryEntry): Promise<T>
  cancel(entry: QueryEntry): void
}

export const runCacheOperation = async <T>(
  ctx: Context,
  cache: QueryCache<T>,
  method: 'refresh' | 'fetch',
  entry: QueryEntry,
) => {
  const active = ctx[signal]
  active.throwIfAborted()

  // Colada replaces pending synchronously when it starts a fetch. A refresh
  // can instead join a component's request or return an already fresh value.
  const previous = entry.pending
  const operation = cache[method](entry)
  const owned = entry.pending === previous ? null : entry.pending

  return new Promise<T>((resolve, reject) => {
    const cancel = () => {
      reject(active.reason)
      if (owned && entry.pending === owned) cache.cancel(entry)
    }

    operation.finally(() => active.removeEventListener('abort', cancel)).then(resolve, reject)
    if (active.aborted) {
      cancel()
      return
    }
    active.addEventListener('abort', cancel, { once: true })
  })
}

// Direct browser calls can supply a signal. Compiled calls inherit the routine's signal.
export const bindQuery = <Input, Output>(load: (params: Input, signal?: AbortSignal) => Promise<Output>) => {
  return bindLoader((ctx, params) => load(params, ctx[signal]), load)
}

// Shared source calls these operations without the context parameter.
// The compiler injects it at the matching call sites and task boundaries.
type Operations = {
  parallel<T extends Record<string, () => Promise<unknown>>>(
    tasks: T,
  ): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }>
  sleep(ms: number): Promise<void>
  withTimeout<T>(ms: number, task: () => Promise<T>): Promise<T>
}

export const Routine = Object.freeze({
  createContext,
  run,
  parallel: parallel as unknown as Operations['parallel'],
  sleep: sleep as unknown as Operations['sleep'],
  withTimeout: withTimeout as unknown as Operations['withTimeout'],
  isCancelled(error: unknown) {
    return (error as { name?: string } | null)?.name === 'AbortError'
  },
  isTimeout(error: unknown) {
    return (error as { name?: string } | null)?.name === 'TimeoutError'
  },
  CTX(): RoutineContext {
    throw new Error('Routine.CTX() is only available in a compiled shared loader')
  },
})
