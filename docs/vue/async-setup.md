# Async setup and error handling

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

Use a [shared loader](../data/loaders.md) in `<script setup>` when a component owns
its data. Pages have a Suspense boundary. Add a nested `<Suspense>` to
show local loading UI and an [error boundary](#component-error-capture)
to recover locally.

## Async component setup

[WeeklyContext.go.vue](../../samples/dashboard/src/components/WeeklyContext.go.vue) shows how to
load data owned by a component. Import a typed loader from `*.go.ts` and
await it directly in a top-level `const`.

```vue
<script setup lang="ts">
import { loadPeriodPercent } from '../core/portfolio.go'

const percent = await loadPeriodPercent('1W')
</script>

<template>
  <strong>Portfolio last week · {{ percent }}</strong>
</template>
```

Go starts independent async component setups concurrently and publishes their
HTML, Teleports and setup data in template order. On a new browser mount,
Vue can show a Suspense `#fallback` while those setups run. Each loader
still runs its own awaits in order. Use `Routine.parallel` when independent
reads need to overlap inside one loader.

In the dashboard, open Holdings and compare an asset. The
[comparison panel](../../samples/dashboard/src/components/PerformanceNote.go.vue)
loads the weekly and [monthly](../../samples/dashboard/src/components/MonthlyContext.go.vue)
percentages in separate components. Each has a 500 ms deadline and its own
Suspense and error boundaries. Retrying one period leaves the other visible.
Only the two percentages or their public errors enter the setup payload.

**Every awaited setup result is public hydration data.** Return only the
fields needed in the browser. Supported values are JSON scalars, named records,
arrays and nullable records. Keep private intermediate requests inside a
loader. A setup result cannot be `undefined` or an unnamed object spread.

- The [Go platform](../../packages/platform-vue/go/page.go) calls `SetRequest(ctx, client)`
  and checks `Err()` before publishing a render. It encodes `SetupData()`
  with `encoding/json` in a separate JSON script.
- The [browser platform](../../packages/platform-vue/src/index.ts) calls
  `provideSetup(app, initial)` from `@go-ssr/runtime/setup` before mounting.
  An async instance claims its own values once. A later mount runs the JS
  loader. Unmounting cancels its request automatically. The runtime handles
  this cancellation without triggering a fallback or reporting an app error.
  Loader failures still reach Vue's error handlers.
- Keep filenames relative to the Vite root and use the same initial component
  tree on both sides. The loader keys include the filename, binding and
  instance path. The Vite plugin preserves Vue's top-level `await` transform.
  The dashboard reference renderer accepts the same public setup snapshot.

## Component error capture

Use `<ErrorBoundary>` for local recovery in shared components. To migrate
a direct `onErrorCaptured` hook, remove the hook and its failure flag. Move
the affected subtree into the default slot. Use `#error="{ error, clearBoundaryError }"` for recovery. The
public fields are `status`, optional `statusText` and `message`. Browser
errors also keep their original cause. SSR joins public messages and omits
private causes. Listen for new client failures with `@error`. With
`retry-on-client`, a server failure gets one retry after mounting. Manual
recovery remounts just the affected subtree. The Go host can register
`HandlerOptions.OnBoundaryError` to receive the original error and its
private causes. Hydration reuses the public error without reporting it
again. A failed client retry emits its own `@error` event.

```vue
<script setup lang="ts">
import ErrorBoundary from '@go-ssr/runtime/ErrorBoundary.go.vue'
import WeeklyContext from './WeeklyContext.go.vue'
</script>

<template>
  <ErrorBoundary>
    <WeeklyContext />
    <template #error="{ error, clearBoundaryError }">
      <p>{{ error.message }}</p>
      <button type="button" @click="clearBoundaryError">Retry</button>
    </template>
  </ErrorBoundary>
</template>
```

Recoverable Colada failures are available in query state. A throw propagates
to the nearest boundary. Use `createError` from `@go-ssr/runtime/errors`
to give the browser an explicit status and public message.

On the server, a failed subtree cancels its pending descendants and waits
for them to finish. Go discards the subtree's HTML, Teleports and hydration
state, then renders the fallback. The browser reads the public error
snapshot before mounting, so the failed branch makes no initial request.
A failure in the fallback propagates to the next boundary.

For comparison tests, give the Node reference renderer the setup snapshot
from Go. Without that snapshot, Vue can capture a descendant's error after
the parent has rendered. Its single pass cannot revisit the parent to
produce the same fallback HTML.
