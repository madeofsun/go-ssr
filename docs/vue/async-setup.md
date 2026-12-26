# Async setup and error handling

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

Use a [shared loader](../data/loaders.md) in `<script setup>` when a component owns
its data. Wrap the component in `<Suspense>` for pending UI and add a
[parent error boundary](#component-error-capture) for failures.

## Async component setup

[WeeklyContext.go.vue](../../samples/dashboard/src/components/WeeklyContext.go.vue) shows how to
load data owned by a component. Import a typed loader from `*.go.ts` and
await it directly in a top-level `const`.

```vue
<script setup lang="ts">
import { loadWeekPercent } from '../core/portfolio.go'

const percent = await loadWeekPercent()
</script>

<template>
  <p>{{ percent === '' ? 'Weekly performance unavailable' : percent }}</p>
</template>
```

Place the component under `<Suspense>`. During buffered SSR, Go waits for the
default branch in render order. On a new browser mount Vue can display
`#fallback` while waiting. Recover in the loader or in a parent component.
The dashboard reuses the 500 ms chart deadline and displays an unavailable
message on failure. An uncaught server error aborts page delivery.
Use `Routine.parallel` inside a loader to overlap independent work.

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

[WeeklyNote.go.vue](../../samples/dashboard/src/components/WeeklyNote.go.vue) keeps a
failed weekly query local to the comparison panel. Place a synchronous parent
around the async child, with a `Suspense` ancestor for the loading state.

```vue
<script setup lang="ts">
import { onErrorCaptured, ref } from 'vue'
import WeeklyContext from './WeeklyContext.go.vue'

const failed = ref(false)
onErrorCaptured(() => {
  failed.value = true
  return false
})
</script>

<template>
  <strong v-if="failed">Weekly performance unavailable</strong>
  <WeeklyContext v-else />
</template>
```

Use one hook per boundary and declare its local `ref(false)` immediately
before the hook. The compiler accepts the synchronous, zero-argument callback
above. It can only set that flag and stop propagation. Keep the failing child
out of the fallback branch. Place unrelated queries outside the boundary
because a failed render runs the boundary component again.

Go buffers the subtree's HTML, Teleports and setup results. When a descendant
loader fails, Go discards that output and renders the fallback. The public
snapshot carries a boolean marker for this instance. The browser and Node
reference consume it before rendering, so hydration skips the failed query.
Vue handles later errors through the hook. A fresh mount can try again.
A failure in the fallback propagates to the next boundary. Request cancellation
stops rendering. Go panics and arbitrary Vue error callbacks are outside this
contract.
