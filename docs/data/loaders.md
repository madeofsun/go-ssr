# Async loaders

[go-ssr](../../README.md) / [Documentation](../README.md) / [Data](../README.md#data)

Use `@go-ssr/runtime/async` to coordinate [typed queries](queries.md#unified-data-client)
in a shared module. Start with sequential calls when one result depends on
another. For independent requests, use [parallel loaders](#parallel-loaders)
with [deadlines](#deadlines-and-delays).

## Sequential async loaders

Declare async functions or async arrow constants in a registered `*.go.ts`
module. Each call receives the active context automatically. The following
example performs two dependent GETs in order.

```ts
import { defineQuery } from '@go-ssr/runtime/data'

export type Input = { key: string }
export type Item = { name: string }
export const lookup = defineQuery<Input, Item>('/api/item')

const read = async (key: string) => await lookup({ key })

export const resolveName = async (key: string): Promise<string> => {
  const first = await read(key)
  const second = await read(first.name)
  return first.name + ':' + second.name
}
```

- Start a loader from browser code with `Routine.run(root, loader, ...args)`.
  Call `root.cancel()` on navigation or unmount. To inherit an existing abort
  signal, use `Routine.createContext({ signal })`. Each root owns its cancellation.
  The [Vite plugin](../../packages/compiler-vue/src/vite.ts) rewrites both browser and
  Node builds. Direct calls to compiled loaders and passing an untransformed
  function to `Routine.run` fail. Plain browser queries still accept an explicit
  `AbortSignal` as their second argument.
- In a loader, import `Routine` and use `Routine.CTX().cancelled` to read the
  current cancellation flag. A local `const ctx = Routine.CTX()` is also allowed.
  Contexts cannot be passed as data, returned or used to cancel a parent.
- Exported functions become Go functions with `ctx context.Context` and
  `client *data.Client` before their declared arguments. Record arguments use
  pointers. Sequential calls run in the current goroutine. Each await checks the error
  and cancellation before continuing. `Promise<T>` becomes `(T, error)` and
  `Promise<void>` becomes `error`.
- Use typed parameters and declare queries and helpers before use in the same
  module. Return annotations are optional when the compiler can infer one type.
  Use `await` in a `const` initializer, standalone statement or `return await`.
  For a nested expression, await into a local first. Guards may return early.
  Stored promises, raw Promise helpers, raw timers and shared mutations are rejected.
- Rendering stays synchronous. Apply [deadlines and delays](#deadlines-and-delays)
  inside loaders.

The [shared fixture](../../tests/fixtures/sequential.go.ts) runs in
[generated Go](../../packages/compiler/tests/loaders.test.ts) and
[both Vite builds](../../samples/playground/platform/boundaries.test.mjs).

## Parallel loaders

Use `await Routine.parallel(...)` when operations are independent. Using
`read` and `Item` from the preceding example, the two lookups here can overlap.
The loader needs the primary item. It can still render if the related lookup fails.

```ts
import { Routine } from '@go-ssr/runtime/async'

export type Details = { primary: Item, related: Item | null }

export const loadDetails = async (key: string): Promise<Details> => {
  return await Routine.parallel({
    primary: async () => await read(key),
    related: async () => {
      try {
        return await read(key + '-related')
      } catch {
        return null
      }
    },
  })
}
```

Each task receives the group's child context automatically. Catch an optional
failure inside its task to provide a fallback. The first unhandled failure
cancels the siblings. Once every started task has exited, including its
`finally` block, the group reports `ParallelError` (Go `routine.ErrParallel`).
This applies even when only one task fails. Use `Routine.isParallelError(error)`
in an outer catch. Handle a specific error inside its task. An enclosing
cancellation or deadline takes precedence, including during cleanup.
In comparison, `Promise.all` rejects
on the first failure and leaves siblings running. Cancellation is cooperative.
A task that ignores cancellation can hold the group open indefinitely.

The [Go runtime](../../packages/runtime/go/routine/parallel.go) uses `errgroup.WithContext`. Each
generated callback writes one field of a typed Go struct. The
[JS runtime](../../packages/runtime/src/async.ts) uses a child abort signal and returns
the keys in declaration order. Both close the child scope on success or
failure. A group failure leaves its parent available for recovery. Cancelling
the parent cancels nested groups and prevents a successful fallback.

- Provide a non-empty object literal with distinct static names and zero-argument
  async arrows. Await each operation inside the callback. For a recoverable
  task you can use `() => Routine.result(load())`. Nested groups are allowed.
- Read the result as a record or destructure it directly, for example
  `const { primary, related: extra } = await Routine.parallel(...)`. Loaders
  support the same destructuring as shared helpers, including defaults and
  object rest when the remaining fields are known. Use a standalone
  `await Routine.parallel(...)` if any callback returns `void`.
- Tasks can read captured data. Writes to that data and captures of a parent
  context are rejected. Use `Routine.CTX().cancelled` inside the task to check
  its own scope.

The [parallel fixture](../../tests/fixtures/parallel.go.ts) runs in
[generated Go](../../packages/compiler/testdata/parallel_test.go) and
[both Vite builds](../../samples/playground/platform/boundaries.test.mjs).

## Recoverable results

Use `Routine.result` for a failure that should leave siblings running. The
compiler starts the wrapped call in the current scope. Pass an async call
directly or use `() => read(key)`. A zero-argument async arrow can also
return a synchronous expression, as in `Routine.result(async () => formatUTC(1))`,
or combine multiple awaited steps. Stored promises and arbitrary callbacks
are rejected.

```ts
import { Routine, type RoutineResult } from '@go-ssr/runtime/async'

export const optionalName = async (key: string): Promise<string> => {
  const item: RoutineResult<Item> = await Routine.result(read(key))
  if (item.ok) return item.value.name
  if (Routine.isTimeout(item.error)) return 'Unavailable'
  throw item.error
}

export const loadPair = async (key: string): Promise<Details> => {
  const { primary, related } = await Routine.parallel({
    primary: async () => await read(key),
    related: () => Routine.result(read(key + '-related')),
  })
  return { primary, related: related.ok ? related.value : null }
}
```

The `ok` check distinguishes a successful `value` (including zero, false or
null) from an opaque `error`. You can also compare `ok` with `true` or `false`
using `===` or `!==`. For example, after `if (item.ok === false) throw item.error`,
you can read `item.value`. The type annotation is optional. Rethrow the error
or pass it to a Routine error predicate. Extract public data before
returning it to Vue setup or a shared Colada query. An enclosing cancellation
or deadline always propagates. No manual cancellation is needed.

A helper returning `RoutineResult<Item>` can supply a
`RoutineResult<Item | null>` binding, including through `Routine.withTimeout`.
You can also widen a required payload to allow `undefined`. Conditional
expressions and separate returns infer the wider compatible payload in either
branch order. Widening preserves the original success or failure. Narrowing
a possibly absent payload requires a guard on the successful value.

Wrapping a helper that already returns `RoutineResult<T>` produces
`RoutineResult<RoutineResult<T>>`. Check `outer.ok` before reading the inner
result, then check `outer.value.ok` before reading its value. This keeps a
failure of the wrapper, such as a timeout, distinct from a failure the helper
already captured.

The same widening rules apply inside nested results. For example, a helper
returning `RoutineResult<RoutineResult<number>>` can supply a
`RoutineResult<RoutineResult<number | undefined>>`. Each result keeps its
own success or failure, and a successful zero stays distinct from a missing
value.

## Deadlines and delays

Use `await Routine.sleep(ms)` for a cancellable delay and
`await Routine.withTimeout(ms, async () => ...)` to give an operation a
deadline. This example retries a timed-out lookup once. Cancelling the parent
during the delay prevents the retry.

```ts
import { Routine } from '@go-ssr/runtime/async'

export const readWithRetry = async (key: string): Promise<Item> => {
  try {
    return await Routine.withTimeout(250, async () => await read(key))
  } catch (error) {
    if (!Routine.isTimeout(error)) throw error
  }
  await Routine.sleep(50)
  return await Routine.withTimeout(500, async () => await read(key))
}
```

- Durations are whole milliseconds from 0 through 2,147,483,647. The compiler
  rejects invalid literals. Both runtimes check computed durations. A zero
  sleep completes immediately. A zero timeout skips the callback and fails
  with a timeout.
- Use a zero-argument async arrow. The compiler supplies a child context and
  infers the result type, including `void`. Inside the callback,
  `Routine.CTX().cancelled` observes that child. A shorter parent deadline
  still applies to every nested operation.
- On expiry, the child cancels its pending sleeps, queries and parallel groups.
  The caller waits for the callback and its cleanup to finish. A late value
  cannot override expiry. Catch the timeout **outside** the callback to
  recover in a live parent. Inside a parallel task, handling a timeout there
  lets siblings continue.
- Cancellation is cooperative. Blocking code can delay the timer or cleanup.
  Both runtimes check the earliest enclosing deadline before starting another
  operation, entering recovery or publishing an outcome. This includes checks
  after encoding query parameters and after evaluating a loader's return
  expression. Synchronous work can run past its deadline. Its late value is
  discarded and subsequent queries are skipped. Cancellation takes precedence
  even if the transport rejects with a different error.
  [Go](../../packages/runtime/go/routine/time.go) uses `context.WithTimeout` in the current goroutine.
  [JS](../../packages/runtime/src/async.ts) aborts the child signal with `TimeoutError`.
  Both runtimes release timers when the callback exits, after its cleanup.
  A sibling that blocks JavaScript after that point cannot turn a completed
  callback into a timeout. Work still awaiting a response or continuation
  can reach its deadline on one target before the other.

The [timer fixture](../../tests/fixtures/timers.go.ts) exercises the same loaders
with simulated time in [Go](../../packages/compiler/testdata/timers_test.go)
and [both Vite builds](../../samples/playground/platform/boundaries.test.mjs).

## Concurrency safety and diagnostics

Tasks can read the same records and arrays. Shared code cannot write to
them, even through a local alias, helper parameter, or nested reference
retained by a spread. This rule also applies to sequential code because
the same helper can run in multiple tasks. TypeScript `readonly` is optional.
The [source checks](../../packages/compiler/src/safety.ts) inspect every shared
helper before code generation, including helpers unused by the current page.
The compiler then checks calls against supported signatures.

For example, assigning to `row.name` in a helper produces this diagnostic
in the Go generator.

```text
error  src/items.go.ts:3:3: Shared data is read-only. This write can affect another task through an alias.
3 |   row.name = 'new'
  |   ^^^^^^^^^^^^^^^^
help  Return a new value. When changing a nested field, copy each record along the path.
```

Return a replacement record from the helper. For a nested update, copy the
changed record and its parent. Other tasks can keep reading the original.

```ts
type Row = { name: string }
type Selection = { row: Row }

const rename = (selection: Selection, name: string): Selection => {
  return { ...selection, row: { ...selection.row, name } }
}
```

The compiler checks native source. Callers in handwritten Go and browser
code must keep inputs stable until the loader finishes. The runtime does
not deep-copy or freeze them. Browser event handlers and client-only code
can still update browser state. The [immediate watcher](../vue/components.md#lazy-computed-values-and-immediate-watchers)
exception allows one initialization of an empty setup ref. A
[component boundary](../vue/async-setup.md#component-error-capture) can render
a recovery slot after a descendant fails.

Go generation and Vite report the original file, line, column and a source
excerpt. The command-line generators color errors, underlines and hints on
interactive terminals. Set `NO_COLOR=1` for plain output. Redirected output
and programmatic error messages are plain by default. A `CompilerDiagnostic`
exposes `filename`, one-based `start` and exclusive `end` positions, `sourceLine`,
`reason` and an optional `hint`.

## Recovering from loader errors

Use `try/catch` around an awaited operation. A catch can return a fallback,
await another loader or rethrow the original error. For example, an optional
lookup can recover from a timeout and propagate other failures.

```ts
import { Routine } from '@go-ssr/runtime/async'

export const optionalItem = async (key: string): Promise<Item | null> => {
  try {
    return await Routine.withTimeout(250, async () => await read(key))
  } catch (error) {
    if (Routine.isTimeout(error)) return null
    throw error
  }
}
```

To reject invalid data from a loader, use `throw Error('Invalid result')`
with a literal message. The compiler emits a Go error. A rejected Colada
query can be retried.

Use `catch { ... }` when the error is irrelevant. A named error is opaque.
Rethrow it or inspect it with `Routine.isCancelled`, `Routine.isTimeout` or
`Routine.isParallelError`. If the current scope has been cancelled, generated
code skips recovery and still runs `finally`. An active parent can recover
from a failed child operation.

## Synchronous cleanup

A `finally` block runs once after the protected body and any matching catch.
It runs before execution continues past the block, before a pending return
reaches the caller and before an error reaches an outer catch. Nested finalizers
run from the innermost scope outward. The return expression is evaluated before
cleanup. A loader that is already cancelled at entry never enters its body.

Keep cleanup synchronous. The compiler accepts local constants, conditionals
and calls to supported synchronous helpers. It rejects `return`, `throw`,
`await`, unawaited async calls and shared mutation inside `finally`. The usual
restrictions on shared library calls still apply.

Vite keeps JavaScript's native exception handling. In Go, a protected block
returns a typed result, a flag distinguishing return from fallthrough, and an
error. The generated code runs cleanup before forwarding that outcome.
Only returned errors participate in recovery. Go panics are outside this model.
The [cleanup fixture](../../tests/fixtures/cleanup.go.ts) uses a paired helper to
trace the order in generated Go and both Vite targets.
