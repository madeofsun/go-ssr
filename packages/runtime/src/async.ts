export type RoutineResult<T> =
  | {
      readonly ok: true
      readonly value: T
    }
  | {
      readonly ok: false
      readonly error: unknown
    }

export class ParallelError extends Error {
  constructor() {
    super('Parallel task failed')
    this.name = 'ParallelError'
  }
}

export type RoutineContext = {
  readonly cancelled: boolean
}

export type RoutineController = {
  cancel(): void
} & RoutineContext

type Deadline = {
  at: number
  expire(): void
}

type Context = RoutineController & {
  readonly [signal]: AbortSignal
  readonly [deadline]?: Deadline
  throwIfCancelled(): void
  readonly app?: object
}

type Loader<Args extends unknown[], T> = (...args: Args) => Promise<T>
export type CompiledLoader<Args extends unknown[], T> = (ctx: Context, ...args: Args) => Promise<T>

// The implementation lives on the callable itself. No registry or ambient
// "current" scope is shared by overlapping requests.
const implementation = Symbol('compiled loader')
const signal = Symbol('routine signal')
const deadline = Symbol('routine deadline')

export const bindLoader = <Args extends unknown[], T>(
  body: CompiledLoader<Args, T>,
  entry: Loader<Args, T> = async () => {
    throw new TypeError('Start a shared loader with Routine.run(context, loader, ...args)')
  },
) => {
  Object.defineProperty(entry, implementation, { value: body })
  return entry
}

// An injected function is already bound to this app. Retain the same
// cancellation and publication checks as a compiled setup loader.
export const bindInjection = <Args extends unknown[], T>(service: Loader<Args, T>) =>
  bindLoader<Args, T>((_, ...args) => service(...args))

type ContextOptions = {
  signal?: AbortSignal
  app?: object
}

const createContext = ({ signal: parent, app }: ContextOptions = {}): RoutineController => {
  return makeContext(parent, new AbortController(), app)
}

const makeContext = (
  parent: AbortSignal | undefined,
  owner: AbortController,
  app?: object,
  limit?: Deadline,
): Context => {
  const active = parent ? AbortSignal.any([parent, owner.signal]) : owner.signal
  // A synchronous computation can run past a timer before the event loop
  // delivers it. Expire the owning scope so siblings see the same reason.
  const checkDeadline = () => {
    if (limit && !active.aborted && performance.now() >= limit.at) limit.expire()
  }

  return Object.freeze({
    [signal]: active,
    [deadline]: limit,
    app,
    throwIfCancelled() {
      checkDeadline()
      active.throwIfAborted()
    },
    get cancelled() {
      checkDeadline()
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
  ctx.throwIfCancelled()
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
  ctx.throwIfCancelled()
}

const withTimeout = async <T>(
  parent: Context,
  ms: number,
  task: (child: Context, finish: () => void) => Promise<T>,
) => {
  const active = timerSignal(parent, ms)
  const timeout = () => new DOMException('Routine deadline exceeded', 'TimeoutError')
  if (ms === 0) throw timeout()

  const owner = new AbortController()
  const at = performance.now() + ms
  const inherited = parent[deadline]
  const limit = inherited && inherited.at <= at ? inherited : { at, expire: () => owner.abort(timeout()) }
  const child = makeContext(active, owner, parent.app, limit)
  if (limit !== inherited) {
    const timer = setTimeout(limit.expire, ms)
    child[signal].addEventListener('abort', () => clearTimeout(timer), { once: true })
  }

  // Compiled callbacks close their deadline at exit, even on a synchronous
  // return or throw. Keep a fallback for failures before callback entry.
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    try {
      child.throwIfCancelled()
    } finally {
      child.cancel()
    }
  }

  try {
    child.throwIfCancelled()
    return await task(child, finish)
  } finally {
    finish()
    parent.throwIfCancelled()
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

  ctx.throwIfCancelled()
  try {
    return await loader[implementation](ctx, ...args)
  } finally {
    // Cancellation takes precedence over both late data and transport errors.
    ctx.throwIfCancelled()
  }
}

// Even the direct-call shorthand is lowered to a thunk. It cannot start a
// request before the compiler has supplied the current scope.
const result = async <T>(ctx: Context, task: (ctx: Context) => Promise<T>): Promise<RoutineResult<T>> => {
  const active = ctx?.[signal]
  if (!active) throw new TypeError('Routine.result() requires a compiled shared loader')
  ctx.throwIfCancelled()
  let value: T
  try {
    value = await task(ctx)
  } catch (error) {
    ctx.throwIfCancelled()
    return { ok: false, error }
  }
  ctx.throwIfCancelled()
  return { ok: true, value }
}

// The compiler supplies the parent and adds a hidden child parameter to
// every callback. Keep each group's cancellation state local to this call.
const parallel = async (parent: Context, tasks: Record<string, (child: RoutineController) => Promise<unknown>>) => {
  const active = parent?.[signal]
  if (!active) throw new TypeError('Routine.parallel() requires a compiled shared loader')
  parent.throwIfCancelled()

  const child = makeContext(active, new AbortController(), parent.app, parent[deadline])
  let failed = false

  try {
    // Each wrapper settles successfully so Promise.all joins even siblings
    // that take time to stop. Entries keep input order across completion races.
    const entries = await Promise.all(
      Object.entries(tasks).map(async ([name, task]) => {
        try {
          child.throwIfCancelled()
          return [name, await task(child)] as const
        } catch {
          failed = true
          child.cancel()
        }
      }),
    )
    parent.throwIfCancelled()
    if (failed) throw new ParallelError()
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
  ctx.throwIfCancelled()

  // Colada replaces pending synchronously when it starts a fetch. A refresh
  // can instead join a component's request or return an already fresh value.
  const previous = entry.pending
  const operation = cache[method](entry)
  const owned = entry.pending === previous ? null : entry.pending

  return new Promise<T>((resolve, reject) => {
    const cancel = () => {
      // A joined request belongs to another caller. For our own request,
      // wait for operation to settle even if a newer fetch has replaced it.
      if (!owned) {
        reject(active.reason)
        return
      }
      if (entry.pending === owned) cache.cancel(entry)
    }

    operation.finally(() => active.removeEventListener('abort', cancel)).then(resolve, reject)
    if (active.aborted) {
      cancel()
      return
    }
    active.addEventListener('abort', cancel, { once: true })
  }).finally(() => ctx.throwIfCancelled())
}

// Associate the fetch with its owning cache before the loader starts.
const queryApps = new WeakMap<AbortSignal, object>()
export const scopeQuery = (signal: AbortSignal, app: object) => queryApps.set(signal, app)

export const runQueryLoader = async <Args extends unknown[], T>(
  signal: AbortSignal,
  loader: Loader<Args, T>,
  ...args: Args
) => {
  const ctx = createContext({ signal, app: queryApps.get(signal) })
  try {
    return await run(ctx, loader, ...args)
  } catch (error) {
    signal.throwIfAborted()
    throw new Error('Query failed', { cause: error })
  }
}

// Direct browser calls can supply a signal. Compiled calls inherit the routine's signal.
export const bindQuery = <Input, Output>(
  load: (params: Input, signal?: AbortSignal, checkCancelled?: () => void, app?: object) => Promise<Output>,
) => {
  return bindLoader<[params: Input, signal?: AbortSignal], Output>(
    (ctx, params) => load(params, ctx[signal], ctx.throwIfCancelled, ctx.app),
    load,
  )
}

// Shared source calls these operations without the context parameter.
// The compiler injects it at the matching call sites and task boundaries.
type Operations = {
  result<T>(operation: Promise<T> | (() => Promise<T>)): Promise<RoutineResult<T>>
  parallel<T extends Record<string, () => Promise<unknown>>>(
    tasks: T,
  ): Promise<{ [K in keyof T]: Awaited<ReturnType<T[K]>> }>
  sleep(ms: number): Promise<void>
  withTimeout<T>(ms: number, task: () => Promise<T>): Promise<T>
}

export const Routine = Object.freeze({
  createContext,
  run,
  result: result as unknown as Operations['result'],
  parallel: parallel as unknown as Operations['parallel'],
  sleep: sleep as unknown as Operations['sleep'],
  withTimeout: withTimeout as unknown as Operations['withTimeout'],
  isParallelError(error: unknown) {
    return error instanceof ParallelError
  },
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
