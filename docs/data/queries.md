# Typed HTTP queries

[go-ssr](../../README.md) / [Documentation](../README.md) / [Data](../README.md#data)

Use `defineQuery` for an HTTP endpoint. Prefetch page data with
[Pinia Colada](#shared-pinia-colada-queries) or await a loader in
[component setup](../vue/async-setup.md#async-component-setup) for data specific to one subtree.
See [parallel loaders](loaders.md#parallel-loaders) for coordinating independent requests.

## Shared Pinia Colada queries

Install `@pinia/colada@2.0.4` in the app if you want to share a query
between Go, route middleware and Vue. Import the optional adapter in the
[app entry](../../samples/dashboard/platform/app.ts).

```ts
import { defineApp } from '@go-ssr/platform-vue'
import { colada } from '@go-ssr/platform-vue/colada'

export const app = defineApp({ root: App, routes, middleware, colada })
```

In a registered `.go.ts` module, declare the loader before the query.
The same definition supplies the key, fetch operation and freshness window
to [Go](../../go-forks/colada/cache.go) and [Vue](https://pinia-colada.esm.dev/advanced/query-cache.html).

```ts
import { defineQueryOptions } from '@pinia/colada'

export const portfolioQueryOptions = defineQueryOptions((params: PortfolioQuery) => ({
  key: ['portfolio', params.page, params.range],
  query: () => loadDashboard(params),
  staleTime: 30000,
}))
```

Prefetch in sequential route middleware. The request cache is available to
later guards and component setup. The compiler binds the browser guard to
its own Pinia, including across awaits, and passes Colada's cancellation
signal to the loader.

```ts
import { useQueryCache } from '@pinia/colada'
import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { portfolioQueryOptions } from '../core/portfolio.go'

export default defineRouteMiddleware(async to => {
  const cache = useQueryCache()
  const range = to.query.range ?? '6M'
  const options = portfolioQueryOptions({ page: to.name, range: range === '' ? '6M' : range })
  await cache.refresh(cache.ensure(options))
  return true
})
```

A shared `.go.vue` component can read the same key. When inputs can change,
pass a getter to `useQuery` so Vue follows the new key even when the router
reuses the component. Go evaluates the getter once per render and waits for
a successful result. For a fixed key, a direct call such as
`useQuery(settingsQueryOptions())` also works.

```vue
<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { portfolioQueryOptions } from '../core/portfolio.go'

const props = defineProps<{
  page: string
  range: string
}>()
const { data } = useQuery(() => portfolioQueryOptions({ page: props.page, range: props.range }))
</script>

<template>
  <span v-if="data">{{ data.balance }}</span>
</template>
```

- A factory accepts zero arguments or one required typed parameter. Use a
  nonempty array of strings for the key and a direct call to a shared loader
  for `query`. The optional literal `staleTime` is in milliseconds and defaults
  to 5000. A value of zero makes the next refresh eligible immediately.
- `refresh` reuses fresh data and joins pending work for the same key.
  `fetch` forces a new request. Both return a state whose `data` field is
  available in shared guards. Only successful results enter `colada-state`.
  Empty arrays, `false` and nullable results are valid data. Throw a loader
  error when a response is invalid.
- The [adapter](../../packages/platform-vue/src/colada.ts) uses Colada's
  `toCacheKey` and `hydrateQueryCache` before the first guard. Each entry
  carries its relative age, so server and browser clocks can differ.
  Treat keys and results as public. Query data is separate from `setup-data`
  and `pinia-state`.
- Use the full Colada API for browser-only behavior such as mutations,
  optimistic updates, polling and cache invalidation. The
  [dashboard](../samples/dashboard.md) prefetches on initial navigation and
  lets the mounted view manage later refreshes and retries.

## Unified data client

Declare a query in a registered shared `.go.ts` module alongside the input
and output types. The [dashboard loader](../../samples/dashboard/src/core/portfolio.go.ts)
runs the two Overview queries in parallel. Holdings, Transactions and
Watchlist only request the summary.

| Query | Deadline | If the query fails |
| --- | --- | --- |
| `/api/portfolio/summary?page=Overview` | 2 s | Cancel any pending chart request. SSR returns 502 for a service error or 504 on timeout. A browser refresh keeps the previous data and offers **Retry**. |
| `/api/portfolio/trend?range=6M` | 500 ms | Show balances and holdings with `trend: null`. Keep the selected range and offer **Retry chart**, which requests only the chart. |

On Overview, the 2 s deadline encloses the group so the handler can distinguish
its expiry from a parallel failure. The chart has its own 500 ms deadline.
`Routine.result` captures a chart failure while preserving cancellation from
navigation or a failed summary.

```ts
import { defineQuery } from '@go-ssr/runtime/data'
import { Routine } from '@go-ssr/runtime/async'

export const loadSummary = defineQuery<SummaryQuery, PortfolioSummary>('/api/portfolio/summary')
export const loadTrend = defineQuery<TrendQuery, Trend>('/api/portfolio/trend')

const requiredSummary = async (page: string) => {
  return await Routine.withTimeout(2000, async () => await loadSummary({ page }))
}

const fetchTrend = async (range: string): Promise<Trend | null> => {
  const trend = await Routine.withTimeout(500, async () => await loadTrend({ range }))
  if (trend.range !== range || trend.samples.length === 0 || trend.path === '') return null
  return trend
}

export const loadDashboard = async (params: PortfolioQuery): Promise<PortfolioSnapshot> => {
  if (params.page !== 'Overview') {
    const data = await requiredSummary(params.page)
    return await snapshot(data, params, null)
  }
  return await Routine.withTimeout(2000, async () => {
    const { summary, chart } = await Routine.parallel({
      summary: async () => await loadSummary({ page: params.page }),
      chart: () => Routine.result(fetchTrend(params.range)),
    })
    return await snapshot(summary, params, chart.ok ? chart.value : null)
  })
}
```

The `snapshot` helper checks the page, positions and assets, then combines
the summary, `selectedRange` and nullable chart into a `PortfolioSnapshot`.
The [compiler](../../packages/compiler/src/modules.ts) generates a typed Go query,
a path constant and a [native loader](../../samples/dashboard/.go-ssr/go/core/portfolio.ts.go).
The [HTTP handler](../../samples/dashboard/platform/http.go) validates the URL and runs the
[compiled middleware](../../samples/dashboard/.go-ssr/go/middleware/portfolio.global.ts.go)
with the incoming request context before rendering. Only the page name and
chart range go to the loader.

The [Go client](../../packages/runtime/go/data/client.go) sends only declared parameters. It decodes
the response into fresh generated structs, with a 2 MiB limit, no redirects and
a three-second transport timeout. The shorter loader deadlines apply to
each query. The SSR server applies the URL filter and
visibility, renders HTML and embeds that same public state as escaped JSON.
Keep secrets out of the response type.

[Browser startup](../../samples/dashboard/platform/entry-client.ts) reuses the embedded
state even when the chart is missing. Hydration issues no queries. The
client-only route runs the loader on startup. On page or range changes, including
through browser history, [usePortfolio](../../samples/dashboard/src/composables/usePortfolio.client.ts) calls the
[TypeScript client](../../packages/runtime/src/data.ts) and aborts superseded requests.

```ts
import { Routine } from '@go-ssr/runtime/async'

const root = Routine.createContext()
const state = await Routine.run(root, loadDashboard, { page: 'Watchlist', range: '1M' })
```

The [same-origin Go routes](../../samples/dashboard/platform/queries.go) validate each
browser query and forward only that query to the service. Vite preview proxies
the same paths to the service. The combined `/api/portfolio?page=Overview&range=6M`
endpoint remains available to callers that need the full snapshot.
The [sample data](../../samples/portfolio-service/src/fixture.mjs) is
fictional and read-only. Each browser session applies its own simulated edits.

Use GET queries with a literal local `/api/...` path, required
string parameters and a named record response. Both clients require HTTP 200,
`application/json` and a JSON record of at most 2 MiB. The Vite transform
carries the declared keys and response fields into JavaScript. Extra request
and response properties are ignored. Both clients turn missing required
arrays into empty lists and reject null array elements, malformed nested
records and missing required objects. Use the exact field spelling in JSON.
Go also accepts case-insensitive matches through `encoding/json`.

Calling `defineQuery` directly outside the transform has no TypeScript
metadata. It sends all supplied keys and checks only the outer record.
Data loading stays outside template expressions
and shared synchronous functions. Use `npm run test:dashboard` to run the two
servers on ephemeral ports and exercise the complete flow.
