# Typed HTTP queries

[go-ssr](../../README.md) / [Documentation](../README.md) / [Data](../README.md#data)

Use `defineQuery` for an HTTP endpoint. Load page data in a
[Pinia initializer](../vue/pinia.md#loading-a-store-before-rendering) or await a loader in
[component setup](../vue/async-setup.md#async-component-setup) for data specific to one subtree.
See [parallel loaders](loaders.md#parallel-loaders) for coordinating independent requests.

## Unified data client

Declare a query in a registered shared `.go.ts` module alongside the input
and output types. The [dashboard loader](../../samples/dashboard/src/core/portfolio.go.ts)
runs the two Overview queries in parallel. Holdings, Transactions and
Watchlist only request the summary.

| Query | Deadline | If the query fails |
| --- | --- | --- |
| `/api/portfolio/summary?page=Overview` | 2 s | Cancel any pending chart request. SSR returns 502 for a service error or 504 on timeout. A browser refresh keeps the previous data and offers **Retry**. |
| `/api/portfolio/trend?range=6M` | 500 ms | Show balances and holdings with `trend: null`. Keep the selected range and offer **Retry chart**, which requests only the chart. |

The chart handles its own deadline outside the timeout callback. An aborted
navigation or failed sibling cancels the enclosing task, so the catch block
rethrows in that case.

```ts
import { defineQuery } from '@go-ssr/runtime/data'
import { Routine } from '@go-ssr/runtime/async'

export const loadSummary = defineQuery<SummaryQuery, PortfolioSummary>('/api/portfolio/summary')
export const loadTrend = defineQuery<TrendQuery, Trend>('/api/portfolio/trend')

const requiredSummary = async (page: string) => {
  return await Routine.withTimeout(2000, async () => await loadSummary({ page }))
}

export const loadPerformance = async (range: string): Promise<Trend | null> => {
  try {
    const trend = await Routine.withTimeout(500, async () => await loadTrend({ range }))
    if (trend.range !== range || trend.samples.length === 0 || trend.path === '') return null
    return trend
  } catch (error) {
    if (Routine.CTX().cancelled) throw error
    return null
  }
}

export const loadDashboard = async (params: PortfolioQuery): Promise<Portfolio | null> => {
  if (params.page !== 'Overview') {
    const data = await requiredSummary(params.page)
    return snapshot(data, params, null)
  }
  const { summary, chart } = await Routine.parallel({
    summary: async () => await requiredSummary(params.page),
    chart: async () => await loadPerformance(params.range),
  })
  return snapshot(summary, params, chart)
}
```

The `snapshot` helper checks the page, positions and assets, then combines
the summary, `selectedRange` and nullable chart into a `Portfolio`.
The [compiler](../../packages/compiler/src/modules.ts) generates a typed Go query,
a path constant and a [native loader](../../samples/dashboard/dist-go/core/portfolio.ts.go).
The [HTTP handler](../../samples/dashboard/platform/http.go) validates the URL and runs the
[compiled middleware](../../samples/dashboard/dist-go/middleware/portfolio.global.ts.go)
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
