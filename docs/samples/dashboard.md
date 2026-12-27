# Dashboard example

[go-ssr](../../README.md) / [Documentation](../README.md) / [Samples](../README.md#samples)

The [dashboard](../../samples/dashboard) is a demo application built with go-ssr.
It uses a sample portfolio to show how Go renders Vue and [Vuetify components](../vue/vuetify.md#native-vuetify-subset),
how Pinia reuses server data and how the browser handles subsequent navigation.

![Portfolio demo showing a six-month balance chart, asset allocation and holdings](dashboard.png)

To explore the dashboard with a temporary API, run `npm run dev:dashboard` after
[installing the workspace](running.md#install-dependencies). Open the URL Vite prints.
The production preview below uses a separate, persistent API.

## Production preview

The [portfolio dashboard](../../samples/dashboard/src/App.go.vue) uses two Go
processes. Build both and start the [sample service](../../samples/portfolio-service/platform/main.go)
in one terminal.

```sh
npm run build:dashboard
npm run preview:portfolio
```

On first startup the [sample service](../../samples/portfolio-service/platform/api/store.go)
creates `samples/portfolio-service/var/portfolio.db` with bbolt, an embedded
key-value database. It seeds the portfolio and one document per chart range
from the built fixture in a single transaction. Restarting or rebuilding
preserves the database. For a fresh dataset, supply a new path with
`npm run preview:portfolio -- -db /tmp/another-portfolio.db`. Only the sample
service opens the file. Browser tests use an isolated temporary database.
Watchlist updates to the shared demo portfolio persist in this database.

In a second terminal run `npm run preview:dashboard`. The SSR server listens on
port 4181 and fetches the [summary](http://127.0.0.1:4182/api/portfolio/summary?page=Overview)
and [chart](http://127.0.0.1:4182/api/portfolio/trend?range=6M) from port 4182.
Pass `-addr` to either binary to change its listener, and
`-service http://127.0.0.1:4182` to `./dist/dashboard` to select the upstream origin.
Both run without Node. For the [Vite client preview](http://127.0.0.1:4180/),
run `npm run preview:dashboard:client` with the service running on its default port.

Compare [Go SSR](http://127.0.0.1:4181/) with the [client-only route](http://127.0.0.1:4181/client)
with JavaScript disabled. Try a [filtered chart and table](http://127.0.0.1:4181/?range=1M&filter=Crypto),
[holdings](http://127.0.0.1:4181/holdings), [transactions](http://127.0.0.1:4181/transactions)
or [watchlist](http://127.0.0.1:4181/watchlist). With JavaScript enabled, Vue
hydrates the page. Search, CSV export, watchlist edits and simulated trades
run in the browser. Simulated trades reset on reload. Hiding balances only masks the UI.

[App.go.vue](../../samples/dashboard/src/App.go.vue) keeps the navigation rail and dialogs
mounted while `RouterView` switches among the [four pages](../../samples/dashboard/src/pages).
Their `definePage` names are the page values accepted by the portfolio service.
The [Go matcher](../../samples/dashboard/.go-ssr/go/router.go) and [Vue Router](../../packages/platform-vue/src/index.ts)
use the same files. The browser uses web history for deep links. The standalone
demo uses memory history so its address stays at `/client`.

The pages, rows, dialogs and composables read the same
[Pinia store](../../samples/dashboard/src/stores/portfolio.go.ts).
It holds the current view, including simulated edits, the selected page,
filter, privacy setting and selected symbols. The table and CSV export share its `visible` getter. See
[Pinia stores](../vue/pinia.md) for how Go supplies the initial data.

The dashboard uses the shared [Pinia Colada cache](../data/queries.md#shared-pinia-colada-queries).
[Middleware](../../samples/dashboard/src/middleware/portfolio.global.go.ts)
prefetches `['portfolio', page, range]` for the first view. Go serializes the
result once. The browser runs the guard again and reuses the query while
it is fresh. A client-only start fills the same cache before mounting.

[usePortfolio](../../samples/dashboard/src/composables/usePortfolio.client.ts)
observes the displayed query. A page or range change requests fresh quotes,
including on Back and Forward. Until that request succeeds the previous
snapshot stays visible. A chart retry uses `['trend', range]` and updates
only the chart. The query signal cancels the shared loader when a newer
navigation replaces a pending request.

The cache holds service data. Filters, privacy settings, drawer state and
selected symbols stay in the view. The Node reference renderer seeds the same
key with the fixture.

[AssetDetails.vue](../../samples/dashboard/src/components/dialogs/AssetDetails.vue)
saves a watchlist change through a [typed mutation](../data/queries.md#browser-mutations).
While the save is pending the action is disabled. A failure leaves the prior
membership visible and allows another attempt. A successful save invalidates
the portfolio keys and refreshes the active view. Simulated trades are reapplied
to the new snapshot.

To follow a simulated purchase, start in
[TradeForm.vue](../../samples/dashboard/src/components/dialogs/TradeForm.vue).
The form displays a quote and emits the same validated order on save.
[DashboardDialog.vue](../../samples/dashboard/src/components/DashboardDialog.vue)
forwards the order to `trade` in the root. The root records the edit and
navigates to Transactions. The dialog and its children run inside `ClientOnly`.
The browser downloads the [dialog chunk](../vue/client-only.md#load-a-component-on-demand)
the first time you open it. A loading message stays visible until the dialog
is ready. If the download fails, dismiss the error to return to the page.
Closing the form resets the quantity while the root remembers the ticker.

## Comparing assets

Open [Holdings with three assets selected](http://127.0.0.1:4181/holdings?compare=AAPL,NVDA,BTC).
Even with JavaScript disabled, the server shows all three projections. After
hydration, use the **Price change** slider to model a move between −20% and
+20%. The calculation leaves cash, holdings and exported data unchanged.

- [AssetRows.go.vue](../../samples/dashboard/src/components/AssetRows.go.vue) owns keyed rows and
  emits separate open and compare events. Its scoped slot supplies each
  asset and its selection state to the parent, which renders Vuetify cells.
- [Comparison.go.vue](../../samples/dashboard/src/components/Comparison.go.vue) uses a numeric
  range model, a computed factor and a typed presentation function. Both
  targets start at +5%. The slider stays local to the mounted component.
- [useNavigation](../../samples/dashboard/src/composables/useNavigation.client.ts) pushes
  named routes and applies the committed route to Pinia on navigation, Back and Forward. [Portfolio edits](../../samples/dashboard/src/core/portfolio.client.ts)
  reapply simulated trades to each new service snapshot.
  On Holdings, opening the comparison also loads the
  weekly portfolio change. Filters, masking and moving the slider stay local.
  The SSR route stores up to three distinct symbols in
  the URL, so avoid putting private selections in links. The client-only
  demo keeps selection in memory.
