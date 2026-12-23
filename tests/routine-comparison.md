# Iteration 9 concurrency comparison

The [Routine proposal](../ROADMAP.md#iteration-9-design) needs a parallel
operation that owns its tasks. A failed task should signal cancellation, wait
for every started callback to finish cleanup and then report the failure.
These experiments tested library behavior and a standalone JavaScript sketch.
The [parallel loader implementation](../docs/data/loaders.md#parallel-loaders) now uses
Go errgroup and a JS child abort signal. The [shared fixture](fixtures/parallel.go.ts)
exercises the same contract on both targets.

## What ran

The JavaScript cases ran 20 times on Node 26.15.1. The Go cases ran 20 times
per module version with the race detector, Go 1.27.5 and `GOMAXPROCS=4`.
The tests used explicit gates to control completion order. They measured
behavior, not throughput. All dependencies were isolated from the apps.

| Candidate | Observed behavior | Implication |
| --- | --- | --- |
| [Effect 4.2.1](https://effect.website/docs/v4/concurrency/basic-concurrency) | Default execution was sequential. With concurrency enabled, failure aborted a cooperative sibling and its Effect finalizer ran before group failure. A wrapped Promise ignoring the signal could still resume afterward. | Use cooperative cancellation and wait for the underlying task callbacks to finish. |
| [Async.js 3.2.6](https://caolan.github.io/async/v3/docs.html#parallel) | Named tasks were convenient. The group rejected while a sibling was still blocked. Its work and cleanup ran after rejection. | Keep the named callback syntax. Implement cancellation and waiting in the JS runtime. |
| [Go errgroup](https://pkg.go.dev/golang.org/x/sync/errgroup) | The first error cancelled the group. Wait returned that error after sibling cleanup. A successful Wait also cancelled the group context. | Generate one result slot per key, wait for the group and check the parent before returning success. |
| [Go singleflight](https://pkg.go.dev/golang.org/x/sync/singleflight) | Overlapping calls with the same key received the same result pointer. A subsequent call ran again. Cancelling the first caller also failed a still-active waiter when the first caller owned the work context. | Deduplication needs a separate lifetime and ownership policy. Keep it outside Routine. |

Both Go packages were tested with `golang.org/x/sync` v0.11.0 and v0.25.0.
Their module files require Go 1.18 and 1.26 respectively. The repository
now requires Go 1.26.0, so v0.25.0 is compatible with the module baseline.
These experiments used Go 1.27.5. The planned service client will handle
request deduplication separately from parallel execution.

## Cases to keep in the compiler and runtime tests

1. **Sibling failure.** Block one task and fail another. Check that the first
   task gets a cancellation signal. Delay its cleanup and verify that the
   group remains pending. After cleanup the caller must receive the original
   failure. The JS sketch observed failure, abort, cleanup and rejection in
   that order. A task that never exits can hold up the group indefinitely.
2. **Parent cancellation.** A Go child can swallow cancellation and return
   nil, making Wait return nil. The cancelled parent must still prevent success.
   In the JS sketch, cancelling one of two concurrent calls to the same loader
   affected only that invocation, even when its task returned a fallback.
3. **Partial results.** Both JS libraries preserved the successful result when
   the other task recovered locally. The Go test recovered from an expired child
   deadline while the sibling completed normally. Catch optional failures inside
   tasks and keep the enclosing scope's cancellation check.
4. **Named results.** Completing B before A preserved the values under their
   keys in both JS libraries. The observed key enumeration order was A/B in
   Effect and B/A in Async.js. The JS sketch assembled the record using the
   declared key order. Preserve this order on both targets.
