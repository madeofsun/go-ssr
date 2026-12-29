# Typed HTTP queries

[go-ssr](../../README.md) / [Documentation](../README.md) / [Data](../README.md#data)

Use `defineQuery` for an HTTP endpoint. Prefetch page data with
[Pinia Colada](#shared-pinia-colada-queries) or await a loader in
[component setup](../vue/async-setup.md#async-component-setup) for data specific to one subtree.
See [parallel loaders](loaders.md#parallel-loaders) for coordinating independent requests.

## Shared Pinia Colada queries

Install `@pinia/colada@2.0.4` alongside Pinia in the application.
`defineApp` installs Colada and creates a cache for each server request or
browser application. The same cache is available to route middleware and Vue.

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

A shared `.go.vue` component can read the same key. Pass a getter to `useQuery`
when the key depends on a prop or another reactive value. Vue follows the key
when the router reuses the component. Go evaluates the options once per render.
For a fixed key, you can pass the options directly.

```vue
<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { portfolioQueryOptions } from '../core/portfolio.go'

const props = defineProps<{
  page: string
  range: string
}>()
const { data, status, isLoading } = useQuery(() => portfolioQueryOptions({ page: props.page, range: props.range }))
</script>

<template>
  <span v-if="data">{{ data.balance }}</span>
  <p v-else-if="status === 'error'">Portfolio unavailable.</p>
  <p v-else-if="isLoading">Loading portfolio…</p>
</template>
```

To wait in setup, import `useSuspenseQuery` from `@go-ssr/platform-vue/colada`
and await it at the top level. Place a `<Suspense>` ancestor around the
component. The query keeps its reactive refs after the first result settles.

```ts
import { useSuspenseQuery } from '@go-ssr/platform-vue/colada'

const { data, status } = await useSuspenseQuery(() => portfolioQueryOptions({ page: props.page, range: props.range }))
```

- A factory accepts zero arguments or one required typed parameter. Use a
  nonempty array of strings for the key and a direct call to a shared loader
  for `query`. The optional literal `staleTime` is in milliseconds and defaults
  to 5000.
- Both composables expose `data`, `status`, `error`, `isPending`, `isLoading`,
  and `asyncStatus` in shared setup. Setup continues with the current refs. Independent reads run concurrently before Go renders the component. An
  error sets `status` to `'error'` and exposes the public message `Query failed`.
  The query keeps previous data when a refresh fails.
- A query refresh joins pending work for the same key. During SSR, a request
  reuses settled results across middleware and components. The browser
  restores those results before the first guard and reuses them during
  hydration, even with `staleTime: 0`. After hydration, `refresh` follows
  Colada's freshness rules. `fetch` forces a new request during SSR or after
  hydration. Both methods return a state with `data` on success and reject on
  failure when called directly on the cache.
- The [adapter](../../packages/platform-vue/src/colada.ts) uses Colada's
  `toCacheKey` and `hydrateQueryCache` before the first guard. Each entry
  carries its relative age, so server and browser clocks can differ.
  Failed entries carry an error flag and any previous data.
  Treat keys and results as public. For each cold `useQuery()` call,
  `setup-data` records a pending marker. During hydration a setup snapshot
  such as `const initial = status.value` still sees `pending`. The template
  reads the settled refs. Only `colada-state` carries the query results.
- Use [typed mutations](#browser-mutations) for writes and the Colada API for
  polling and cache invalidation. The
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
[compiled route loader](../../samples/dashboard/.go-ssr/go/loaders/portfolio.ts.go)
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
through browser history, the [navigation adapter](../vue/routing.md#navigation-loaders)
requests the next snapshot from Go and cancels superseded requests.
A browser can also run the same loader directly.

```ts
import { Routine } from '@go-ssr/runtime/async'

const root = Routine.createContext()
const state = await Routine.run(root, loadDashboard, { page: 'Watchlist', range: '1M' })
```

The [same-origin Go routes](../../samples/dashboard/platform/queries.go) validate each
browser query and forward only that query to the service. Vite preview proxies
the same paths to the dashboard host. The combined `/api/portfolio?page=Overview&range=6M`
endpoint remains available to callers that need the full snapshot.
The [sample data](../../samples/portfolio-service/src/fixture.mjs) is
fictional. The service stores the shared watchlist. The dashboard host stores
private watchlists. Simulated trades are local to
the mounted browser view.

`defineQuery` declares a read. Use it for endpoints that the host allows during
rendering and prefetch, including read-only endpoints that accept POST. GET is
the default and takes a named record of required strings. To send a structured
JSON body, pass a literal `{ method: 'POST' }` beside the local `/api/...` path.

```ts
export type Search = { limit: number }
export type Matches = { names: string[] }
export const search = defineQuery<Search, Matches>('/api/search', { method: 'POST' })
```

Both clients require HTTP 200, `application/json` and a JSON response record of
at most 2 MiB. The Vite transform carries the declared input and response
fields into JavaScript. Extra request and response fields are ignored. Both
clients turn missing required arrays into empty lists and reject null array
elements, malformed nested records and missing required objects. Use the exact
JSON field spelling. Go also accepts case-insensitive matches through
`encoding/json`.

Calling `defineQuery` outside the transform uses the supplied input record and
checks the response's outer record. Data loading stays outside template
expressions and shared synchronous functions.

## Browser mutations

Declare a write with `defineMutation` in a registered shared module. The
compiler generates the path and record types for the Go host. In browser
code, bind the declaration to the current Colada cache. Mutations can run
after an asynchronous confirmation, during autosave or more than once in
an interaction. Node SSR and Go SSR cannot execute mutations.

```ts
// watchlist.go.ts
import { defineMutation } from '@go-ssr/runtime/data'

export type WatchlistUpdate = {
  symbol: string
  watched: boolean
}

export const updateWatchlist = defineMutation<WatchlistUpdate, WatchlistUpdate>('/api/watchlist')
```

```ts
// Browser component setup
const cache = useQueryCache()
const { mutateAsync, isLoading, error } = updateWatchlist.useMutation()

const save = async () => {
  await mutateAsync({ symbol: 'AAPL', watched: true })
  await cache.invalidateQueries({ key: ['portfolio'] })
}
```

Colada tracks pending and error state. The [dashboard action](../../samples/dashboard/src/components/dialogs/AssetDetails.vue)
shows pending, retry and active query invalidation.

A navigation response can still be in flight when a mutation succeeds.
In browser setup, `usePendingQueryUpdates()` from `@go-ssr/platform-vue`
returns a function that registers a synchronous edit on the current navigation. The edit receives each query snapshot just before it enters
the cache. Check the key before editing. A canceled read discards its edits.
Later reads and the current cache are unaffected. The dashboard applies
acknowledged membership to both asset lists and revalidates the destination
for changes made in other tabs.

### Host and credential handling

The Go client constructs a fresh request to the configured origin. The
incoming cookie, authorization, `Sec-Fetch-*` headers and raw URL stay on the
host. By default, browser transport uses `credentials: 'omit'`, same-origin mode and a
redirect error policy. Browsers can add their own Fetch Metadata headers.
Use `ctx.setRequestStrategy()` in a plugin to choose which browser requests
receive credentials or additional headers. The strategy belongs to one app
and receives the endpoint and intent, including navigation. The
[dashboard plugin](../../samples/dashboard/src/plugins/credentials.client.ts)
opts in for private accounts. In Go, use `WithRequestHeaders` to supply a
request-scoped policy. Keep sensitive headers scoped to the intended service.

The host owns endpoint validation, authentication, authorization and
cross-site request policy. See the [local watchlist example](../samples/dashboard.md#private-watchlists-on-the-local-dashboard)
for an application-specific policy. Anonymous mode still edits shared demo data.

Run `npm run test:dashboard` to exercise the two servers and the browser flow.
