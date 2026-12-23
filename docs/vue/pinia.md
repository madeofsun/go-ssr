# Pinia stores

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

Use a store when multiple components need the same state. For example, the
[playground counter](../../samples/playground/src/components/Counter.go.vue) logs
two minutes and the [reading page](../../samples/playground/src/pages/%5Bshelf%5D/index.go.vue)
updates its progress bar. Both call `useCounterStore()`. The parent keeps
its display settings local.

Put one [Pinia Setup Store](https://pinia.vuejs.org/core-concepts/#setup-stores)
in each `src/stores/*.go.ts` file and register it in the generator's `modules`
list. Use a unique literal ID. The compiler rejects Option Stores.

```ts
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export const useCounterStore = defineStore('counter', () => {
  const count = ref(0)
  const minutes = computed(() => count.value * 2)
  const reachedGoal = computed(() => minutes.value >= 10)

  const increment = $clientOnly(() => {
    count.value++
  })

  return { count, minutes, reachedGoal, increment }
})
```

- Initialize every state ref. Use an explicit type for empty arrays,
  nullable records and object literals, as in `ref<Book[]>([])` or
  `ref<Book | null>(null)`. Return every binding once using shorthand.
- Write pure synchronous getters with `computed`. A getter can read an
  earlier getter. Go evaluates each on first access and caches the result
  for that render.
- Wrap each browser action in `$clientOnly` as shown for `increment`.
  Both server builds remove those functions and their exclusive imports.
  Browser events can mutate refs.
- Bind the store in component setup. Pinia unwraps refs on the store.
  To destructure reactively, use `const { model, visible } = storeToRefs(portfolio)`
  as in [AssetLedger.go.vue](../../samples/dashboard/src/components/AssetLedger.go.vue).
  Read `model.value.page` in script and `model.page` in the template.

```vue
<script setup lang="ts">
import { useCounterStore } from '../stores/counter.go'

const counter = useCounterStore()
</script>

<template>
  <button @click="counter.increment">{{ counter.minutes }} minutes</button>
</template>
```

The [compiler](../../packages/compiler-vue/src/pinia.ts) generates a typed
[Go store](../../samples/playground/dist-go/stores/counter.ts.go) with a call to the
[Pinia runtime](../../go-forks/pinia/pinia.go). The render buffer owns one root. Multiple
components share a store within that render. Concurrent requests have
independent state and getter caches. A failed component boundary discards
stores first used in its abandoned subtree.

## Loading a store before rendering

The [portfolio store](../../samples/dashboard/src/stores/portfolio.go.ts) returns
a shared `initialize` action alongside its state, getters and browser actions.

```ts
const initialize = async (query: PortfolioQuery) => {
  const next = await loadDashboard(query)
  if (!next) return false
  model.value = next
  return true
}
```

Await one imported shared loader. Put parallel queries, timeouts and
recovery in that loader. Assign the result directly with
`model.value = await load(query)`, or stage it as above and assign the
result or its fields to one or more refs. Write each ref at most once.
An optional rejection guard must precede all writes.

The [dashboard middleware](../../samples/dashboard/src/middleware/portfolio.global.go.ts)
checks for an existing snapshot before starting the loader. Even a partial
snapshot with a missing chart contains positions.

```ts
import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { usePortfolioStore } from '../stores/portfolio.go'

export default defineRouteMiddleware(async (to, from) => {
  // Later navigations refresh in place, preserving local trades and selections.
  if (from !== undefined) return true
  const portfolio = usePortfolioStore()
  if (portfolio.model.positions.length > 0) return true

  const range = to.query.range ?? '6M'
  return await portfolio.initialize({ page: to.name, range: range === '' ? '6M' : range })
})
```

Return the awaited initializer directly from the middleware, outside
`try/catch`. This prevents later reads in the same guard from relying on
values checked before initialization. Put recovery logic in the loader.
Vite passes the navigation's Routine context. Go calls the generated
[InitializePortfolioStore](../../samples/dashboard/dist-go/stores/portfolio.ts.go)
on the request's Pinia root. A rejected result blocks navigation. The
dashboard treats an invalid service snapshot as HTTP 502. Errors or cancellation
leave the previous state intact.

A guard can inspect defaults before initialization. Success replaces those
defaults and their cached getters for subsequent guards and components.
Each native store accepts one successful initialization. Once rendering starts,
components can only read the store.

After a successful render, `out.Pinia.State()` contains the public state
of the stores actually used. Go serializes it once with `encoding/json`
into the `pinia-state` script. Exclude secrets from the state types.
[Browser startup](../../packages/platform/src/index.ts) restores
`pinia.state.value` before component setup, following
[Pinia's SSR hydration guidance](https://pinia.vuejs.org/ssr/#state-hydration).
The same guard runs on hydration and skips the loader. On the client-only
route it loads the initial portfolio before mounting. Pinia plugins and subscriptions are outside the shared subset.
