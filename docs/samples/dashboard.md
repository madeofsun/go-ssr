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

[App.go.vue](../../samples/dashboard/src/App.go.vue) wraps `<Page>` in `<Layout>`.
All [four pages](../../samples/dashboard/src/pages) select the same
[dashboard layout](../../samples/dashboard/src/layouts/dashboard.go.vue).
The header, rail and selected ticker survive route changes. Pages use
[layout actions](../../samples/dashboard/src/composables/useDashboardActions.client.ts)
to open dialogs, navigate and export holdings.
Their `definePage` names are the page values accepted by the portfolio service.
The [Go matcher](../../samples/dashboard/.go-ssr/go/router.go) and [Vue Router](../../packages/platform-vue/src/index.ts)
use the same files. The browser uses web history for deep links. The standalone
demo uses memory history so its address stays at `/client`.

The [account plugin](../../samples/dashboard/src/plugins/account.go) reads
the request's portfolio owner. It publishes the display name, initials and whether watchlists are private.
The [Vue plugin](../../samples/dashboard/src/plugins/account.ts) restores them
for the layout and profile dialog. The standalone client uses the demo profile.
The [trades plugin](../../samples/dashboard/src/plugins/trades.client.ts)
keeps one simulated trading ledger per browser app. It stays out of both
server bundles and the hydration payload.

The pages, rows, dialogs and composables read the same
[Pinia store](../../samples/dashboard/src/stores/portfolio.go.ts).
It holds the current view, including simulated edits, the selected page,
filter, privacy setting and selected symbols. The table and CSV export share its `visible` getter. See
[Pinia stores](../vue/pinia.md) for how Go supplies the initial data.

The dashboard uses the shared [Pinia Colada cache](../data/queries.md#shared-pinia-colada-queries).
All four pages register the [portfolio loader](../../samples/dashboard/src/loaders/portfolio.go.ts) through `meta.loaders`. It uses Vue Router's `defineColadaLoader` and shares the same query options as the components.
Go runs it before rendering and sends the entry keyed by
`['portfolio', page, range]` with the document. Hydration reuses that data.
The standalone client requests it on startup.

Changing the page or range, including through Back and Forward, sends one
request to `/__data/` with the destination path and query. On Overview,
Go fetches the summary and chart in parallel. Other pages need only the summary.
Filter and privacy changes skip this request. A newer navigation cancels
the previous one. If a required read fails, the current page stays visible
and **Retry** requests the failed destination again.

[usePortfolio](../../samples/dashboard/src/composables/usePortfolio.client.ts)
observes the active query. A chart retry uses `['trend', range]` and updates
only the chart. The Vite client preview needs the dashboard Go server on
port 4181. The dashboard host forwards direct reads and anonymous writes to the portfolio service on port 4182.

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
forwards the order to `trade` in the layout. The layout records the edit and
navigates to Transactions. The dialog and its children run inside `ClientOnly`.
The browser downloads the [dialog chunk](../vue/client-only.md#load-a-component-on-demand)
the first time you open it. A loading message stays visible until the dialog
is ready. If the download fails, dismiss the error to return to the page.
Closing the form resets the quantity while the layout remembers the ticker.

## Private watchlists on the local dashboard

By default, the demo shares a single watchlist. To try two isolated accounts,
start the portfolio service as described above, then run the compiled Go
dashboard in a separate terminal. In Bash or zsh, generate a different random
token for each user. Keep terminal output private.

```sh
alice=$(openssl rand -hex 32)
bob=$(openssl rand -hex 32)
printf 'Alice token %s\nBob token %s\n' "$alice" "$bob"
DASHBOARD_USERS="{\"alice\":\"$alice\",\"bob\":\"$bob\"}" ./dist/dashboard
```

Open `http://127.0.0.1:4181` in two separate browser profiles. Enter
`alice` or `bob` with that user's token as the password. Open an asset
under **Holdings**, add it to the watchlist, and reload **Watchlist**.
Only that user sees the selection. Both users still see the same quotes
and holdings. The standalone `/client` path redirects to the SSR entry.

Each account starts with an empty list. The Go host stores only membership
in `go-ssr-dashboard/watchlists.db` under the user's configuration directory.
Set `DASHBOARD_WATCHLIST_DB` to an absolute path outside the repository to
use another file. Membership is keyed by username and survives token rotation.
Reusing a username restores that user's saved list.

Use this mode only on loopback with the compiled dashboard. It uses
[HTTP Basic authentication](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Authentication)
over local HTTP. The server requires a loopback IP listener. Keep it off
public networks and out of Vite preview. A browser may remember credentials
until you close its session. The host checks a custom action header and
uses [Go's cross-origin protection](https://pkg.go.dev/net/http#CrossOriginProtection)
for writes. Upstream portfolio requests carry no browser credentials.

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
  On Holdings, opening the comparison loads the
  [weekly and monthly performance widgets](../../samples/dashboard/src/components/PerformanceNote.go.vue)
  concurrently. Each has a 500 ms deadline. Retry one while the other stays
  visible. Filters, masking and moving the slider stay local.
  The SSR route stores up to three distinct symbols in
  the URL, so avoid putting private selections in links. The client-only
  demo keeps selection in memory.

## Recovery after a failed request

The [application error page](../../samples/dashboard/src/Error.go.vue)
shows a public message for an invalid link, an unknown page or a failed
initial load. **Try again** reloads the same URL after a service failure.
**Go to Overview** clears the invalid route and filters.

The dashboard sets `navigationErrors: 'inline'` in `defineApp` so a failed
navigation keeps the working page and its retry controls. The Go host uses
`Page.WriteError` to return the same public status and message as JSON to
the navigation adapter. The error document contains no cached portfolio.
