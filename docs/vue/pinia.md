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
[Go store](../../samples/playground/.go-ssr/go/stores/counter.ts.go) with a call to the
[Pinia runtime](../../go-forks/pinia/pinia.go). The render buffer owns one root. Multiple
components share a store within that render. Concurrent requests have
independent state and getter caches. A failed component boundary discards
stores first used in its abandoned subtree.

## Hydrating a store

Use [shared Colada queries](../data/queries.md#shared-pinia-colada-queries) for
server data. Keep view choices, local edits and getters in Pinia. If an app
already has a complete initial state, Go can call the generated `Seed…`
function before the first use of that store.

After a successful render, `out.Pinia.State()` includes the public state
of the stores actually used. Go serializes it once into the `pinia-state`
script. [Browser startup](../../packages/platform-vue/src/index.ts) restores
`pinia.state.value` before middleware, following
[Pinia's SSR hydration guidance](https://pinia.vuejs.org/ssr/#state-hydration).
Keep secrets out of the state types.

The [dashboard handler](../../samples/dashboard/platform/http.go) builds a
working model from the cached portfolio and validated URL choices.
`Page.Dehydrate` selects just the view fields for Pinia hydration.
The Node reference uses the equivalent `dehydrate` option on
`renderPage`. The [browser](../../samples/dashboard/src/composables/usePortfolio.client.ts)
combines those fields with the cached query before rendering. This keeps a
single copy of the positions, trades and chart in the HTML.

When migrating a shared `store.initialize()` action, move its loader to a
query factory and await `cache.refresh(cache.ensure(options))` in the guard.
Include every input that changes the result in its key. Remove the action and
any imports from `@go-ssr/runtime/pinia`. The query cache now tracks freshness.
