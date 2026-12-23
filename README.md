# go-ssr

Server-side rendering for Vue in native Go.

The playground serves the same Vue client from two SSR implementations. Vue 3.5.48
provides the reference in Node. The [compiler](packages/compiler-vue)
generates [native Go types and functions](apps/playground/dist-go)
from the [shared reading-list UI](apps/playground/src). The binary embeds the
Vite browser assets and public fixture data. It runs without a server-side
JavaScript engine.

See the [roadmap](ROADMAP.md) for supported features and current limitations.
The [Vue SSR compatibility matrix](tests/vue-ssr.md) links each tracked case
to its local test or explains why it remains unsupported or excluded.
Node.js stream APIs are outside the project scope.

## Using the packages in another project

Use the [dashboard](apps/dashboard) as a working reference. Start with its
[generator](apps/dashboard/platform/generate.mjs), [Vite config](apps/dashboard/vite.config.ts),
[Vue app](apps/dashboard/platform/app.ts) and [Go handler](apps/dashboard/platform/http.go).
The dashboard's portfolio service, extra watch paths and build tags belong to that example.

The four npm libraries share a version. The corresponding Go module is
`github.com/madeofsun/go-ssr`. Once the npm packages and Go tag for 0.1.0 are published,
install the matching versions in an application with its own `go.mod`.

```sh
npm install @go-ssr/platform@0.1.0 @go-ssr/runtime@0.1.0 vue@3.5.48 vue-router@5.7.6 pinia@4.1.1
npm install -D vite@8.4.5
go get github.com/madeofsun/go-ssr/packages/platform/go@v0.1.0
```

`@go-ssr/platform` brings in both compilers. Its `generate` helper infers the
import path of `dist-go` from the enclosing module and the application's directory.
Use `importPath` to override that destination. The separate `runtimeModule`
option changes the source of the Go runtime and Go ports for a fork that has
its own module path. It also works with `compile` and `compileFiles`.

The minimal Vite config uses the app directory as its root.

```ts
import { vueGo } from '@go-ssr/platform/vite'

export default vueGo({ root: new URL('./', import.meta.url) })
```

By default the dev server runs `platform/generate.mjs`, builds the Go package
in `platform/` with the `dev` tag and discovers styles from `/platform/entry-client.ts`.
Set `platformDir` for a different app-relative directory, `clientEntry` for
a different browser entry URL, `tags` for additional Go tags and `watch` for
extra files or directories relative to the app. Vite watches the enclosing
`go.mod` and `go.sum` automatically.

To pack the libraries locally after installing workspace dependencies, run
`npm run pack:packages` from the workspace root. It writes the archives to `dist/packages/`.
Install all four tarballs together for an unpublished version. For local Go
development, use a `go.work` file or a `replace` directive pointing to this checkout.

## License

The project is available under the [MIT license](LICENSE). The Go ports
retain the upstream notices for [Pinia](go-forks/pinia/LICENSE),
[Vue Router](go-forks/vue-router/LICENSE) and [Vuetify](go-forks/vuetify/LICENSE.md).

The Vite preset emits `assets/NOTICES.txt` for each production client and
reference server build. The production HTML links to the browser notices at
`/assets/NOTICES.txt`. Keep these files with the corresponding bundles.
Vite inventories bundled npm packages. Use the [dashboard config](apps/dashboard/vite.config.ts)
as an example of adding notices for assets and separately licensed code.
Review any linked packages and dependencies that ship their own additional notices.

The playground, dashboard and portfolio service each embed the same
[Go notices](internal/notices/NOTICES.txt). Run any of the binaries with
`-licenses` to print them without starting a server. After changing Go dependencies,
run `go mod download` and `npm run generate:notices`, then review the updated texts.
`npm test` runs `npm run check:notices` after building both apps and their reference
servers. The check compares the embedded notices with the licenses on disk and
the modules linked into each binary.

## Project layout

Shared libraries live in `packages/`. Each library keeps TypeScript in `src/`
and its Go implementation in a sibling `go/` directory. All Go packages use
the workspace [go.mod](go.mod).

| Library | TypeScript | Go |
| --- | --- | --- |
| Platform | [Vite, app startup and Node SSR](packages/platform/src) | [HTTP, assets, page rendering and traces](packages/platform/go) |
| Runtime | [Browser and Node helpers](packages/runtime/src) | [SSR](packages/runtime/go/ssr), [data](packages/runtime/go/data) and [concurrency](packages/runtime/go/routine) |
| Compiler | [Shared compiler](packages/compiler/src) and [Vue compiler](packages/compiler-vue/src) | [Go source linker](packages/compiler/go/gofiles) |

[`go-forks/`](go-forks) contains native implementations of the parts of
[Vue Router](go-forks/vue-router), [Pinia](go-forks/pinia) and [Vuetify](go-forks/vuetify)
used by the generated code. The browser uses the upstream npm packages.

The dashboard and playground share `@go-ssr/platform` and
`github.com/madeofsun/go-ssr/packages/platform/go`. Each app keeps its business logic in
`src/` and wires it to these libraries in `platform/`.
Keep tooling configuration (`package.json`, `tsconfig.json` and `vite.config.ts`)
at the project root so tools can discover it automatically.

| Project | Application code | Platform code |
| --- | --- | --- |
| Dashboard | [Vue UI and typed queries](apps/dashboard/src) | [Go HTTP server, browser startup, Vue reference and benchmark](apps/dashboard/platform) |
| Playground | [Reading list and presentation helpers](apps/playground/src) | [Go and Node previews, browser startup and code generation](apps/playground/platform) |
| Portfolio service | [Sample data and portfolio selection](apps/portfolio-service/src) | [Dataset generation and HTTP server](apps/portfolio-service/platform) |

The [Vite configuration](packages/platform/src/vite.ts) and [generator](packages/platform/src/generate.ts)
share one route scanner. Each app registers its root component, routes, global
middleware and optional Vue plugins with [`defineApp`](packages/platform/src/index.ts).
The browser restores Pinia and async setup data before mounting. The
[Node reference renderer](packages/platform/src/server.ts) uses the same
navigation and stores for middleware and rendering.

In Go, [`platform.New`](packages/platform/go/server.go) loads the embedded client or
Vite's development shell and returns an HTTP mux. Each [page](packages/platform/go/page.go)
owns a fresh SSR buffer. The app can validate input and seed stores between
`Match` and `Navigate`, then pass its generated renderer to `Render`.
Put `<!--app-state-->` before `<!--app-html-->` in `index.html`.
The [shell](packages/platform/go/shell.go) fills these markers with escaped JSON scripts
and rendered HTML. Place optional Teleport markers such as
`<!--teleport:#comparison-status-->` inside their destination elements after
the app root. See the [dashboard shell](apps/dashboard/index.html).

Both frontends start their shared component tree at `src/App.go.vue`.
The [playground app](apps/playground/src/App.go.vue) passes its books to the
active [route](#playground-routing). The [dashboard app](apps/dashboard/src/App.go.vue) hosts the
active dashboard page, navigation, refresh status and browser dialogs. Both the browser and
server use that same root component. Use `.go.vue` for shared components
and plain `.vue` for [browser-only components](#client-only-components) inside
`<ClientOnly>`.

| Location | Responsibility | Example |
| --- | --- | --- |
| `pages/` | Compose a complete screen | [index.go.vue](apps/playground/src/pages/%5Bshelf%5D/index.go.vue) |
| `middleware/` | Run shared navigation rules before mounting | [portfolio.global.go.ts](apps/dashboard/src/middleware/portfolio.global.go.ts) |
| `components/` | Render parts of a screen, including client-only widgets | [AssetRows.go.vue](apps/dashboard/src/components/AssetRows.go.vue) |
| `stores/` | Share Pinia state across components | [counter.go.ts](apps/playground/src/stores/counter.go.ts), [portfolio.go.ts](apps/dashboard/src/stores/portfolio.go.ts) |
| `composables/` | Keep Vue composables that use reactivity or lifecycle hooks | [useNavigation.client.ts](apps/dashboard/src/composables/useNavigation.client.ts), [useChartTooltip.client.ts](apps/dashboard/src/composables/useChartTooltip.client.ts) |
| `core/` | Define domain models, queries and loaders | [portfolio.go.ts](apps/dashboard/src/core/portfolio.go.ts) |
| `utils/` | Format values and build display data | [format.go.ts](apps/playground/src/utils/format.go.ts), [portfolioView.ts](apps/dashboard/src/utils/portfolioView.ts) |

Both apps discover `src/pages/**/*.go.vue` and `src/middleware/*.go.ts` automatically.
Register other native inputs in each project's `platform/generate.mjs`. The
[dashboard](apps/dashboard/dist-go) and [playground](apps/playground/dist-go)
mirror registered sources in `dist-go/`. For example, `src/pages/holdings.go.vue`
produces [dist-go/pages/holdings.vue.go](apps/dashboard/dist-go/pages/holdings.vue.go).
Browser-only declarations, ordinary TypeScript, CSS and assets stay out of Go.

Both platform renderers call `vueApp.RenderApp` from `dist-go/App.vue.go`.
Go treats each subdirectory as a separate package. Import `dist-go/core`
as `core` for models and loaders. Keep dependencies acyclic by placing types
used by both pages and components in `src/core/`. Commit generated files with
their sources and keep handwritten Go in `platform/`.

Vite writes browser and reference SSR bundles to `dist/client/` and
`dist/server/` beside `dist-go/`. The portfolio service writes `dist/data.json`.
Each project's `embed.go` declares which files to include in its Go binary.
The workspace `dist/` holds executables. Each npm package exports compiled
ESM and generated declarations from its own `dist/`. Vite reads the
[ClientOnly component](packages/runtime/src/ClientOnly.go.vue) directly from source.

## Run

The module requires Go 1.26.0 or later and selects Go 1.27.5 as the
preferred toolchain. Use Node 26 (`.nvmrc` selects 26.15.1). Both apps use Vue 3.5.48,
Pinia 4.1.1, Vite 8.4.5 and TypeScript 6.0.3. Keep the Vue compiler and runtime
on the same Vue and TypeScript versions so pnpm resolves one Vue build.
With nvm installed, run `nvm use` in the workspace root before
running npm scripts. Check the active versions with `go version` and
`node --version`. Use a POSIX shell and install dependencies from the lockfile once.

```sh
npx pnpm@10.18.3 install --frozen-lockfile
```

Installation builds all four libraries. Run `npm run build:packages` to rebuild
them once or `npm run dev:packages` to watch them with `tsc`. JavaScript source
maps point stack traces back to TypeScript when Node runs with
`--enable-source-maps`. Declaration maps let editors navigate from an app
to the library source. Node 26 runs the [shared compiler tests](packages/compiler/tests)
and [Vue compiler tests](packages/compiler-vue/tests) directly against the compiled libraries.

Run Oxlint and Oxfmt from the workspace root to check the apps, packages,
scripts and tests. Append a path to target one project, for example
`npm run lint -- apps/dashboard`.

```sh
npm run lint       # Check JavaScript, TypeScript and Vue
npm run lint:fix   # Apply available safe fixes
npm run fmt:check  # Check formatting without writing files
npm run fmt        # Format files in place
```

Use `type` for TypeScript declarations. Reserve `interface` for declaration
merging, such as the [Vue Router augmentation](packages/platform/src/index.ts).
For those declarations, disable `typescript/consistent-type-definitions` on
the specific line and explain why merging is needed.

Oxfmt skips Markdown, the lockfile, generated output, JSON fixtures and
expected HTML. Formatting a Vue component with scoped CSS can change its
scope ID. Regenerate the affected app's Go files and [verify the HTML against
Vue SSR](#what-must-match) after such changes.

### App commands

Run these scripts from the workspace root with `npm run <script>`.

| Task | Playground | Dashboard |
| --- | --- | --- |
| Start development server | `dev:playground` | `dev:dashboard` |
| Type-check | `typecheck:playground` | `typecheck:dashboard` |
| Generate Go | `generate:playground` | `generate:dashboard` |
| Check generated files | `check:playground:generated` | `check:dashboard:generated` |
| Build native server | `build:playground` | `build:dashboard` |
| Preview native server | `preview:playground` | `preview:dashboard` |
| Test one app | `test:playground` | `test:dashboard` |

### Development servers

Run `npm run dev:playground` and open the URL Vite prints
(normally [localhost:5173](http://localhost:5173/)). Go redirects
`/` to `/reading`. No production build is required.

Try clicking **Log 2 minutes** and changing the button label in
[Counter.go.vue](apps/playground/src/components/Counter.go.vue). Vue updates
the button while keeping the sprint count. Reload to see the new label in
Go-rendered HTML with a fresh counter.

Run `npm run dev:dashboard` and open the URL Vite prints. At startup, the Go
server uses the [portfolio service](#vuetify-dashboard) on `127.0.0.1:4182`
if it is running. Otherwise it starts the same API with in-memory sample data
on a private loopback port. This leaves the persistent database untouched.
Set `PORTFOLIO_SERVICE` to require a specific origin. Go handles the browser's
same-origin API requests too. The Overview page shows both parallel upstream
calls in the server trace.

The terminal labels access traces with `[go-ssr]` and Vite messages with
`[vite]`. Each page request groups upstream calls in start order.
For example, a page that makes two sequential calls might produce this trace.

```text
7:23:16 PM [vite] (server) SSR ready
7:23:17 PM [go-ssr] GET /reading total=8.1ms render=42µs housekeeping=58µs network=8ms requests=2
  ├─ GET /api/shelf status=200 time=3ms
  └─ GET /api/books status=200 time=5ms
```

- `total` covers the Go handler through the response write. It excludes Vite's
  build queue, browser round trip and hydration.
- `render` covers `render.Page` with overlapping upstream HTTP time removed.
  It measures wall time, so CPU work that overlaps a fetch is also excluded.
  Requests that skip rendering show `render=-`.
- `housekeeping` covers the work before and after rendering, including routing,
  middleware, JSON encoding and response writes. It equals `total - render - network`,
  counting skipped rendering as zero.
- `network` counts the time spent fetching responses through the shared Go
  data client, including body reads. Parallel calls count once where they
  overlap. Each GET includes its path, HTTP status and duration. Status 0
  means no response arrived. Query parameters are omitted.
- Pages that use only in-memory data show a single line with `network=0s requests=0`.

| Edit | What happens |
| --- | --- |
| CSS or a client-only component | Vite handles the update in the browser. |
| Shared `.go.vue` template or script | Vue applies HMR while Go rebuilds in the background. Script changes can remount a component. |
| Shared `.go.ts`, Go code or a fixture | The browser reloads when the replacement Go server is ready. |
| Route table | Vite restarts to rescan the pages and update the browser router. |

The [Vite plugin](packages/compiler-vue/src/dev.ts) serves client modules and
forwards page requests to the [playground](apps/playground/platform/main.go)
or [dashboard](apps/dashboard/platform/http.go) Go handler.
The [shared Vite preset](packages/platform/src/vite.ts) follows the client
entry's imports and adds stylesheet links to the HTML head. This lets the
browser paint the styled page before hydration, including scoped Vue styles.
The dashboard also supplies the initial Vuetify theme in the HTML.

Requests wait during a rebuild so HTML and browser code match. Compiler and Go
build failures appear in the terminal and browser overlay. Fix the source and
save to recover. Stop both processes with Ctrl+C.

Development uses temporary Go files and a build overlay. The checked-in
`dist-go/` stays unchanged. Before committing shared source changes, run
`npm run generate:playground` for the playground or `npm run generate:dashboard`
for the dashboard. Run `npm run test:dev` to exercise live edits in isolated
copies of both apps.

### Tests and production preview

The browser tests use Playwright Chromium or locally installed Google Chrome.
If neither is available, run `npx playwright install chromium`.

```sh
npm test
npm run preview:playground
```

Open [the native reading list](http://127.0.0.1:4174/reading) and toggle **Unread only**.
Open **Display settings** to edit the heading, number the visible books, hide authors
or print the list. The print button becomes interactive after Vue mounts.
Try [the empty list](http://127.0.0.1:4174/empty) and [escaping cases](http://127.0.0.1:4174/escaping).
Run `npm run preview:playground:reference` in another terminal for the [Vue reference](http://127.0.0.1:4173).

The Go preview loads embedded public JSON at startup and renders fresh HTML for
each request. Run `npm run build:playground` to regenerate the Go code, build the browser
bundle and compile the binary. Run `npm run build:playground:reference` for the Vite reference builds.

## Playground routing

The playground uses Vue Router 5.7.6. Click a book title, log a reading sprint,
then select **Progress** and **Show unread books**. The shelf layout stays
mounted and the Pinia counter keeps its value across navigation and Back.
A full reload starts a fresh store. Try [unread books](http://127.0.0.1:4174/reading/progress/unread)
or [an unknown page](http://127.0.0.1:4174/reading/archive/missing) directly.

The [Vue Router file-based routing plugin](https://router.vuejs.org/file-based-routing/)
discovers the [playground pages](apps/playground/src/pages). A page beside a
folder of the same name is its layout. Each layout can render another
`<RouterView>`, including through a child component. Folders without a layout
do not consume an outlet. An index page fills the outlet at the parent's URL.
An unmatched outlet renders Vue's empty comment.

| File under `src/pages/` | Purpose | Example |
| --- | --- | --- |
| [`[shelf].go.vue`](apps/playground/src/pages/%5Bshelf%5D.go.vue) | Shelf layout with shared navigation | All shelf pages |
| [`[shelf]/index.go.vue`](apps/playground/src/pages/%5Bshelf%5D/index.go.vue) | Default child | `/reading` |
| [`[shelf]/progress/[[section]].go.vue`](apps/playground/src/pages/%5Bshelf%5D/progress/%5B%5Bsection%5D%5D.go.vue) | Optional filter | `/reading/progress` or `/reading/progress/unread` |
| [`[shelf]/books/[id].go.vue`](apps/playground/src/pages/%5Bshelf%5D/books/%5Bid%5D.go.vue) | Required book ID | `/reading/books/2` |
| [`[shelf]/[...path].go.vue`](apps/playground/src/pages/%5Bshelf%5D/%5B...path%5D.go.vue) | Catch-all with an interactive 404 page | `/reading/archive/missing` |

Add a page under `src/pages/[shelf]/` and run `npm run generate:playground`. The URL comes
from the filename. Use Vue Router's [definePage macro](https://router.vuejs.org/file-based-routing/extending-routes.html)
to give links a short, stable name and pass URL parameters into `defineProps`.
The book page uses `definePage({ name: 'book', props: true })`. The compiler
also accepts the older JSON `<route>` block with `name` and `props`. Use one
declaration per page.

[App.go.vue](apps/playground/src/App.go.vue) passes `books` to the shelf
layout, which forwards it to the child outlet. With `props: true` the
component also receives the current location's params. On a layout this can
include child params. Undeclared attributes follow normal Vue inheritance.

| Segment | Example prop | Native Go type |
| --- | --- | --- |
| `[id]` | `id: string` | `string` |
| `[[section]]` | `section?: string` | `*string` |
| `[...path]` or `[[...path]]` | `path: string` or `path?: string` | `string` or `*string` |
| `[ids]+` or `[[ids]]+` | `ids: readonly string[]` or `ids?: readonly string[]` | `[]string` or `*[]string` |
| `[...parts]+` or `[[...parts]]+` | `parts: readonly string[]` or `parts?: readonly string[]` | `[]string` or `*[]string` |

Omitted optional params are `undefined` in Vue and `nil` in Go. A scalar
catch-all captures the entire suffix, including slashes. Repeatable params
split on raw slashes before decoding, so `a%2Fb/c` becomes `['a/b', 'c']`.
The required scalar catch-all can capture the empty string after a slash.

[BookRow.go.vue](apps/playground/src/components/BookRow.go.vue) links to a book
with `:to="{ name: 'book', params: { shelf, id: book.id } }"`. Named links
inherit required params and optional parent params. An explicit `null` in
the destination clears an optional param. The shelf index link stays active
on descendant pages. Only an exact match gets `aria-current="page"`.

- [Routing configuration](packages/compiler-vue/src/routing.ts) drives both
  Vite's `vue-router/auto-routes` and the standalone Go generator. Builds and
  `npm run typecheck:playground` generate route types in `dist/typed-router.d.ts`.
  `npm run check:playground:generated` checks for stale Go files without writing output.
- The [compiler](packages/compiler-vue/src/router.ts) uses Vue Router's matcher
  at build time for route ranking and path expressions. The [generated Go table](apps/playground/dist-go/router.go)
  compiles these expressions once at startup. Requests run entirely in Go.
  Matching is case-sensitive and strict about trailing slashes.
- The playground HTTP handlers choose a fixture by shelf. Unknown shelves and
  books return 404. The catch-all under a known shelf also returns 404 with
  the layout and working links. Other applications can choose a different
  HTTP status for a catch-all. `/` redirects to `/reading`.
- The [Node reference](apps/playground/platform/entry-server.ts) uses fresh memory
  history for each request. The [browser](apps/playground/platform/entry-client.ts)
  waits for the initial route before hydrating with web history.
- Use one default outlet per layout depth and whole path segments. Named views,
  custom regular expressions, lazy pages, query-driven rendering, custom
  link slots and dynamic registration are outside the current native subset.

The [dashboard](#vuetify-dashboard) uses the same scanner and middleware with four flat pages.

### Navigation middleware

Each app uses one Vue Router `beforeEach` guard and the same ordered
rules in [native Go](go-forks/vue-router/middleware.go). The playground checks navigation
before loading the shelf or rendering the page. A different section of the
same page, a query change or a Back navigation runs the rules again.

Place rules directly under [src/middleware/](apps/playground/src/middleware).
Use an async arrow even for a synchronous check. TypeScript infers the
parameters. This example redirects unrecognized progress sections.

```ts
// src/middleware/validateProgress.go.ts
import { defineRouteMiddleware } from '@go-ssr/runtime/router'

export default defineRouteMiddleware(async (to) => {
  const shelf = to.params.shelf
  if (shelf === undefined) return false
  const section = to.params.section
  if (section !== undefined && section !== 'unread') {
    return { name: 'progress', params: { shelf } }
  }
  return true
})
```

Import named middleware in the page or layout that uses it. Vue Router
extracts the macro at build time. The compiler resolves each import and
emits the ordered Go functions in [router.go](apps/playground/dist-go/router.go).

```vue
<script setup lang="ts">
import validateProgress from '../../../middleware/validateProgress.go'

definePage({
  name: 'progress',
  props: true,
  meta: { middleware: [validateProgress] },
})
</script>
```

1. Global `*.global.go.ts` rules run in filename order.
2. Layout rules run from the outermost layout inward.
3. Page rules run in array order. A rule listed more than once runs at its
   first position. Each rule finishes before the next starts.

| Result | Browser | HTTP request |
| --- | --- | --- |
| `true`, `undefined` or no return | Continue | Continue |
| `false` | Cancel | 403 |
| Internal path or named destination | Redirect | 302 |
| Unhandled failure | Router error | 500 |

Return decisions directly. The compiler rejects `next`, synchronous callbacks,
string registrations and inline rules. Named redirects require a literal
route name and explicit required params. For string redirects use an absolute
local path with URL-encoded values. Redirects must match a route and cannot
contain fragments. Repeated URLs and chains longer than ten redirects fail.
The server checks each hop and sends a single redirect to the final URL.
Expect the destination's rules to run again when the browser requests it.

- `to` and `from` expose `name`, `path`, `fullPath`, `params` and `query`.
  Global and named middleware use generic read-only maps. Missing keys give
  `undefined`. For repeated keys or repeatable parameters middleware sees
  the first value. A bare query flag gives an empty string. Page props retain
  their generated types and complete arrays.
- Middleware runs on SSR and again during hydration. `from` is `undefined`
  on both initial navigations. Use `if (import.meta.env.SSR) return true`
  to skip the server, or `if (!import.meta.env.SSR) return true` to skip
  all browser runs. To skip just the first browser navigation in this SSR
  app, check `!import.meta.env.SSR && from === undefined`. A blocked initial
  navigation replaces the SSR content with a message. An initial browser
  redirect requests the destination's own data before mounting.
- The [request context](packages/runtime/go/ssr/setup.go) shares one Pinia root with rendering.
  Read a store using `const counter = useCounterStore()`, even after an await.
  To load the initial data, end the guard with `return await store.initialize(...)`.
  [Store initialization](#loading-a-store-before-rendering) is the only supported
  write. Read values before starting concurrent tasks. The compiler rejects captured stores.
- Use ordinary shared async loaders and `Routine` operations. An HTTP
  disconnect cancels request work. A newer browser guard cancels the previous
  routine. A superseded result cannot redirect the new navigation.
- `onBeforeRouteLeave` and `onBeforeRouteUpdate` in a `.go.vue` component
  run only in the browser. The reading list asks before discarding an edited
  title. These callbacks can use browser APIs and client-only imports.

Try `/library` for a global redirect, `/reading/progress/typo` for a named
redirect and `/reading/progress?requireGoal=1` for a Pinia check. Each fresh
request starts at zero sprints. During client navigation the same check
allows entry after five sprints.

## Embedded browser assets

The client builds for both apps run [precompression](scripts/precompress.mjs)
after Vite. JavaScript, CSS and other compressible files in `dist/client/assets/`
get Brotli and gzip variants when those variants are smaller. The executable
contains the original files, the smaller variants and an index of their ETags.
The [Go handler](packages/platform/go/assets/assets.go) reads the index once at startup and
serves the requested representation directly from the embedded filesystem.

- Use the original asset URL. The server honors `Accept-Encoding` preferences,
  favors Brotli on ties and sets `Vary: Accept-Encoding`.
- Vite manifest entries with a fingerprint in the filename get
  `Cache-Control: public, max-age=31536000, immutable`. Changing the content
  produces a new URL.
- Stable URLs such as `/assets/NOTICES.txt` use `no-cache` so clients revalidate
  with an ETag. Unchanged representations can return HTTP 304.
- This policy applies to embedded assets only. SSR HTML, API responses and the
  Vite and Node reference servers keep their existing behavior.

## Vuetify dashboard

The [portfolio dashboard](apps/dashboard/src/App.go.vue) uses two Go
processes. Build both and start the [sample service](apps/portfolio-service/platform/main.go)
in one terminal.

```sh
npm run build:dashboard
npm run preview:portfolio
```

On first startup the [sample service](apps/portfolio-service/platform/api/store.go)
creates `apps/portfolio-service/var/portfolio.db` with bbolt, an embedded
key-value database. It seeds the portfolio and one document per chart range
from the built fixture in a single transaction. Restarting or rebuilding
preserves the database. For a fresh dataset, supply a new path with
`npm run preview:portfolio -- -db /tmp/another-portfolio.db`. Only the sample
service opens the file. Browser tests use an isolated temporary database.
The HTTP API is read-only and browser edits are still simulated.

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
run in the browser. Edits reset on reload. Hiding balances only masks the UI.

[App.go.vue](apps/dashboard/src/App.go.vue) keeps the navigation rail and dialogs
mounted while `RouterView` switches among the [four pages](apps/dashboard/src/pages).
Their `definePage` names are the page values accepted by the portfolio service.
The [Go matcher](apps/dashboard/dist-go/router.go) and [Vue Router](packages/platform/src/index.ts)
use the same files. The browser uses web history for deep links. The standalone
demo uses memory history so its address stays at `/client`.

The pages, rows, dialogs and composables read the same
[Pinia store](apps/dashboard/src/stores/portfolio.go.ts).
It owns the latest portfolio, page, filter, privacy setting and selected
symbols. The table and CSV export share its `visible` getter. See
[Pinia stores](#pinia-stores) for how Go supplies the initial data.

To follow a simulated purchase, start in
[TradeForm.vue](apps/dashboard/src/components/dialogs/TradeForm.vue).
The form displays a quote and emits the same validated order on save.
[DashboardDialog.vue](apps/dashboard/src/components/DashboardDialog.vue)
forwards the order to `trade` in the root. The root records the edit and
navigates to Transactions. The dialog and its children run inside `ClientOnly`.
Closing the form resets the quantity while the root remembers the ticker.

### Comparing assets

Open [Holdings with three assets selected](http://127.0.0.1:4181/holdings?compare=AAPL,NVDA,BTC).
Even with JavaScript disabled, the server shows all three projections. After
hydration, use the **Price change** slider to model a move between −20% and
+20%. The calculation leaves cash, holdings and exported data unchanged.

- [AssetRows.go.vue](apps/dashboard/src/components/AssetRows.go.vue) owns keyed rows and
  emits separate open and compare events. Its scoped slot supplies each
  asset and its selection state to the parent, which renders Vuetify cells.
- [Comparison.go.vue](apps/dashboard/src/components/Comparison.go.vue) uses a numeric
  range model, a computed factor and a typed presentation function. Both
  targets start at +5%. The slider stays local to the mounted component.
- [useNavigation](apps/dashboard/src/composables/useNavigation.client.ts) pushes
  named routes and applies the committed route to Pinia on navigation, Back and Forward. [Portfolio edits](apps/dashboard/src/core/portfolio.client.ts)
  reapply simulated trades and watchlist changes to each new service snapshot.
  On Holdings, opening the comparison also loads the
  weekly portfolio change. Filters, masking and moving the slider stay local.
  The SSR route stores up to three distinct symbols in
  the URL, so avoid putting private selections in links. The client-only
  demo keeps selection in memory.

### Unified data client

Declare a query in a registered shared `.go.ts` module alongside the input
and output types. The [dashboard loader](apps/dashboard/src/core/portfolio.go.ts)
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
The [compiler](packages/compiler/src/modules.ts) generates a typed Go query,
a path constant and a [native loader](apps/dashboard/dist-go/core/portfolio.ts.go).
The [HTTP handler](apps/dashboard/platform/http.go) validates the URL and runs the
[compiled middleware](apps/dashboard/dist-go/middleware/portfolio.global.ts.go)
with the incoming request context before rendering. Only the page name and
chart range go to the loader.

The [Go client](packages/runtime/go/data/client.go) sends only declared parameters. It decodes
the response into fresh generated structs, with a 2 MiB limit, no redirects and
a three-second transport timeout. The shorter loader deadlines apply to
each query. The SSR server applies the URL filter and
visibility, renders HTML and embeds that same public state as escaped JSON.
Keep secrets out of the response type.

[Browser startup](apps/dashboard/platform/entry-client.ts) reuses the embedded
state even when the chart is missing. Hydration issues no queries. The
client-only route runs the loader on startup. On page or range changes, including
through browser history, [usePortfolio](apps/dashboard/src/composables/usePortfolio.client.ts) calls the
[TypeScript client](packages/runtime/src/data.ts) and aborts superseded requests.

```ts
import { Routine } from '@go-ssr/runtime/async'

const root = Routine.createContext()
const state = await Routine.run(root, loadDashboard, { page: 'Watchlist', range: '1M' })
```

The [same-origin Go routes](apps/dashboard/platform/queries.go) validate each
browser query and forward only that query to the service. Vite preview proxies
the same paths to the service. The combined `/api/portfolio?page=Overview&range=6M`
endpoint remains available to callers that need the full snapshot.
The [sample data](apps/portfolio-service/src/fixture.mjs) is
fictional and read-only. Each browser session applies its own simulated edits.

Use GET queries with a literal local `/api/...` path, required
string parameters and a named record response. The JS client checks HTTP
status, JSON content type and the top-level record. Field types are checked at
build time and decoded in Go. Data loading stays outside template expressions
and shared synchronous functions. Use `npm run test:dashboard` to run the two
servers on ephemeral ports and exercise the complete flow.

### Async component setup

[WeeklyContext.go.vue](apps/dashboard/src/components/WeeklyContext.go.vue) shows how to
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

- The [Go platform](packages/platform/go/page.go) calls `SetRequest(ctx, client)`
  and checks `Err()` before publishing a render. It encodes `SetupData()`
  with `encoding/json` in a separate JSON script.
- The [browser platform](packages/platform/src/index.ts) calls
  `provideSetup(app, initial)` from `@go-ssr/runtime/setup` before mounting.
  An async instance claims its own values once. A later mount runs the JS
  loader. Unmounting cancels its request automatically. The runtime handles
  this cancellation without triggering a fallback or reporting an app error.
  Loader failures still reach Vue's error handlers.
- Keep filenames relative to the Vite root and use the same initial component
  tree on both sides. The loader keys include the filename, binding and
  instance path. The Vite plugin preserves Vue's top-level `await` transform.
  The dashboard reference renderer accepts the same public setup snapshot.

### Component error capture

[WeeklyNote.go.vue](apps/dashboard/src/components/WeeklyNote.go.vue) keeps a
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

### Sequential async loaders

Declare async functions or async arrow constants in a registered `*.go.ts`
module. Each call receives the active context automatically. The following
example performs two dependent GETs in order.

```ts
import { defineQuery } from '@go-ssr/runtime/data'

export type Input = { key: string }
export type Item = { name: string }
export const lookup = defineQuery<Input, Item>('/api/item')

const read = async (key: string) => await lookup({ key })

export const resolveName = async (key: string): Promise<string> => {
  const first = await read(key)
  const second = await read(first.name)
  return first.name + ':' + second.name
}
```

- Start a loader from browser code with `Routine.run(root, loader, ...args)`.
  Call `root.cancel()` on navigation or unmount. To inherit an existing abort
  signal, use `Routine.createContext({ signal })`. Each root owns its cancellation.
  The [Vite plugin](packages/compiler-vue/src/vite.ts) rewrites both browser and
  Node builds. Direct calls to compiled loaders and passing an untransformed
  function to `Routine.run` fail. Plain browser queries still accept an explicit
  `AbortSignal` as their second argument.
- In a loader, import `Routine` and use `Routine.CTX().cancelled` to read the
  current cancellation flag. A local `const ctx = Routine.CTX()` is also allowed.
  Contexts cannot be passed as data, returned or used to cancel a parent.
- Exported functions become Go functions with `ctx context.Context` and
  `client *data.Client` before their declared arguments. Record arguments use
  pointers. Sequential calls run in the current goroutine. Each await checks the error
  and cancellation before continuing. `Promise<T>` becomes `(T, error)` and
  `Promise<void>` becomes `error`.
- Use typed parameters and declare queries and helpers before use in the same
  module. Return annotations are optional when the compiler can infer one type.
  Use `await` in a `const` initializer, standalone statement or `return await`.
  For a nested expression, await into a local first. Guards may return early.
  Stored promises, raw Promise helpers, raw timers and shared mutations are rejected.
- Rendering stays synchronous. Apply [deadlines and delays](#deadlines-and-delays)
  inside loaders.

The [shared fixture](tests/fixtures/sequential.go.ts) runs in
[generated Go](packages/compiler/tests/loaders.test.ts) and
[both Vite builds](apps/playground/platform/boundaries.test.mjs).

### Parallel loaders

Use `await Routine.parallel(...)` when operations are independent. Using
`read` and `Item` from the preceding example, the two lookups here can overlap.
The loader needs the primary item. It can still render if the related lookup fails.

```ts
import { Routine } from '@go-ssr/runtime/async'

export type Details = { primary: Item, related: Item | null }

export const loadDetails = async (key: string): Promise<Details> => {
  return await Routine.parallel({
    primary: async () => await read(key),
    related: async () => {
      try {
        return await read(key + '-related')
      } catch {
        return null
      }
    },
  })
}
```

Each task receives the group's child context automatically. Catch an optional
failure inside its task to provide a fallback. The first unhandled failure
cancels the siblings. The caller receives that error after every started
task exits, including its `finally` block. In comparison, `Promise.all` rejects
on the first failure and leaves siblings running. Cancellation is cooperative.
A task that ignores cancellation can hold the group open indefinitely.

The [Go runtime](packages/runtime/go/routine/parallel.go) uses `errgroup.WithContext`. Each
generated callback writes one field of a typed Go struct. The
[JS runtime](packages/runtime/src/async.ts) uses a child abort signal and returns
the keys in declaration order. Both close the child scope on success or
failure. A group failure leaves its parent available for recovery. Cancelling
the parent cancels nested groups and prevents a successful fallback.

- Provide a non-empty object literal with distinct static names and zero-argument
  async arrows. Await each operation inside the callback. Nested groups are allowed.
- Read the result as a record or destructure it directly, for example
  `const { primary, related: extra } = await Routine.parallel(...)`. Use a standalone
  `await Routine.parallel(...)` if any callback returns `void`.
- Tasks can read captured data. Writes to that data and captures of a parent
  context are rejected. Use `Routine.CTX().cancelled` inside the task to check
  its own scope.

The [parallel fixture](tests/fixtures/parallel.go.ts) runs in
[generated Go](packages/compiler/testdata/parallel_test.go) and
[both Vite builds](apps/playground/platform/boundaries.test.mjs).

### Deadlines and delays

Use `await Routine.sleep(ms)` for a cancellable delay and
`await Routine.withTimeout(ms, async () => ...)` to give an operation a
deadline. This example retries a timed-out lookup once. Cancelling the parent
during the delay prevents the retry.

```ts
import { Routine } from '@go-ssr/runtime/async'

export const readWithRetry = async (key: string): Promise<Item> => {
  try {
    return await Routine.withTimeout(250, async () => await read(key))
  } catch (error) {
    if (!Routine.isTimeout(error)) throw error
  }
  await Routine.sleep(50)
  return await Routine.withTimeout(500, async () => await read(key))
}
```

- Durations are whole milliseconds from 0 through 2,147,483,647. The compiler
  rejects invalid literals. Both runtimes check computed durations. A zero
  sleep completes immediately. A zero timeout skips the callback and fails
  with a timeout.
- Use a zero-argument async arrow. The compiler supplies a child context and
  infers the result type, including `void`. Inside the callback,
  `Routine.CTX().cancelled` observes that child. A shorter parent deadline
  still applies to every nested operation.
- On expiry, the child cancels its pending sleeps, queries and parallel groups.
  The caller waits for the callback and its cleanup to finish. A late value
  cannot override expiry. Catch the timeout **outside** the callback to
  recover in a live parent. Inside a parallel task, handling a timeout there
  lets siblings continue.
- Cancellation is cooperative. Blocking code can delay the timer or cleanup.
  [Go](packages/runtime/go/routine/time.go) uses `context.WithTimeout` in the current goroutine.
  [JS](packages/runtime/src/async.ts) aborts the child signal with `TimeoutError`.
  Both runtimes release timers when the operation exits.

The [timer fixture](tests/fixtures/timers.go.ts) exercises the same loaders
with simulated time in [Go](packages/compiler/testdata/timers_test.go)
and [both Vite builds](apps/playground/platform/boundaries.test.mjs).

### Concurrency safety and diagnostics

Tasks can read the same records and arrays. Shared code cannot write to
them, even through a local alias, helper parameter, or nested reference
retained by a spread. This rule also applies to sequential code because
the same helper can run in multiple tasks. TypeScript `readonly` is optional.
The [source checks](packages/compiler/src/safety.ts) inspect every shared
helper before code generation, including helpers unused by the current page.
The compiler then checks calls against supported signatures.

For example, assigning to `row.name` in a helper produces this diagnostic
in the Go generator.

```text
error  src/items.go.ts:3:3: Shared data is read-only. This write can affect another task through an alias.
3 |   row.name = 'new'
  |   ^^^^^^^^^^^^^^^^
help  Return a new value. When changing a nested field, copy each record along the path.
```

Return a replacement record from the helper. For a nested update, copy the
changed record and its parent. Other tasks can keep reading the original.

```ts
type Row = { name: string }
type Selection = { row: Row }

const rename = (selection: Selection, name: string): Selection => {
  return { ...selection, row: { ...selection.row, name } }
}
```

The compiler checks native source. Callers in handwritten Go and browser
code must keep inputs stable until the loader finishes. The runtime does
not deep-copy or freeze them. Browser event handlers and client-only code
can still update browser state. The [immediate watcher](#lazy-computed-values-and-immediate-watchers)
exception allows one initialization of an empty setup ref. A
[component boundary](#component-error-capture) can also set its own failure flag.

Go generation and Vite report the original file, line, column and a source
excerpt. The command-line generators color errors, underlines and hints on
interactive terminals. Set `NO_COLOR=1` for plain output. Redirected output
and programmatic error messages are plain by default. A `CompilerDiagnostic`
exposes `filename`, one-based `start` and exclusive `end` positions, `sourceLine`,
`reason` and an optional `hint`.

### Recovering from loader errors

Use `try/catch` around an awaited operation. A catch can return a fallback,
await another loader or rethrow the original error. For example, an optional
lookup can recover from a timeout and propagate other failures.

```ts
import { Routine } from '@go-ssr/runtime/async'

export const optionalItem = async (key: string): Promise<Item | null> => {
  try {
    return await Routine.withTimeout(250, async () => await read(key))
  } catch (error) {
    if (Routine.isTimeout(error)) return null
    throw error
  }
}
```

Use `catch { ... }` when the error is irrelevant. A named error is opaque.
Only `throw error`, `Routine.isCancelled(error)` and `Routine.isTimeout(error)`
can consume it. Go checks wrapped context errors with `errors.Is`. JS checks
the error names `AbortError` and `TimeoutError`. A cancelled root always
rejects a successful fallback, even when the catch handled cancellation.
An active parent can still recover from a failed child operation.

### Synchronous cleanup

A `finally` block runs once after the protected body and any matching catch.
It runs before execution continues past the block, before a pending return
reaches the caller and before an error reaches an outer catch. Nested finalizers
run from the innermost scope outward. The return expression is evaluated before
cleanup. A loader that is already cancelled at entry never enters its body.

Keep cleanup synchronous. The compiler accepts local constants, conditionals
and calls to supported synchronous helpers. It rejects `return`, `throw`,
`await`, unawaited async calls and shared mutation inside `finally`. The usual
restrictions on shared library calls still apply.

Vite keeps JavaScript's native exception handling. In Go, a protected block
returns a typed result, a flag distinguishing return from fallthrough, and an
error. The generated code runs cleanup before forwarding that outcome.
Only returned errors participate in recovery. Go panics are outside this model.
The [cleanup fixture](tests/fixtures/cleanup.go.ts) uses a paired helper to
trace the order in generated Go and both Vite targets.

### Native Vuetify subset

Use explicit named imports from `vuetify/components` in an unscoped `.go.vue`
file. The [compiler](packages/compiler-vue/src/vuetify.ts) selects the matching
[Go renderer](go-forks/vuetify/render.go) for the default light, left-to-right
theme of [Vuetify 4.4.1](https://github.com/vuetifyjs/vuetify/tree/v4.4.1/packages/vuetify/src/components).
Use a default slot, optional `class` and an HTML wrapper for inherited attributes.

| Component | Supported settings |
| --- | --- |
| `VBtn` | Explicit `variant="text"` or `variant="flat"`, optional `aria-label` and browser `@click` |
| `VCard`, `VChip` | Explicit `variant="flat"` |
| `VAvatar`, `VTable` | Default settings |

Unsupported Vuetify imports, variants, props and named slots fail compilation.
Keep other components such as `VDialog` in the browser layer. Run
`npm run test:dashboard` after changing the template, renderer or Vuetify version.
It compares Go HTML with real Vue and Vuetify SSR in Node and checks hydration,
navigation and interactions in Chromium. The full `npm test` includes these checks.
See the [integration trial](ROADMAP.md#dashboard-integration-trial) for tested
scenarios and remaining gaps. To run the same suite with other Playwright
engines, install the matching browsers once and choose the engine per run.

```sh
npx playwright install firefox webkit
DASHBOARD_BROWSER=firefox npm run test:dashboard
DASHBOARD_BROWSER=webkit npm run test:dashboard
```

## Compiling shared TypeScript without Vue

Use [`@go-ssr/compiler`](packages/compiler/src/index.ts) for shared `*.go.ts`
modules containing records, pure functions, queries and async loaders. The
compiler parses source with Babel and uses the Go toolchain to format and
link output. It does not load Vue or run the application code.

```ts
import { compile } from '@go-ssr/compiler'

const go = compile({
  packageName: 'catalog',
  modules: {
    'src/books.go.ts': `
      export type Book = { title: string }
      export const title = (book: Book) => book.title
    `,
  },
})
```

`compile` returns Go source as a string. For one file per module, pass an
additional Go `importPath` to `compileFiles` and use `writeGenerated(directory, files)`.
For example, `src/books.go.ts` becomes `books.ts.go`. Use a separate output
directory for each generator. Each recognizes its own generated file header.

Use [`@go-ssr/compiler-vue`](packages/compiler-vue/src/index.ts) for components,
Pinia stores, route middleware, browser-only code and Vite integration.
It uses the same shared compiler and accepts components and pages alongside
the TypeScript modules.

## Compiling setup and templates

1. [generate.mjs](apps/playground/platform/generate.mjs) registers `*.go.vue` components and
   `*.go.ts` modules. The [setup pass](packages/compiler-vue/src/setup.ts) reads type
   declarations, imports and pure functions. It generates Go structs with JSON tags
   and per-render locals. [render.go](apps/playground/platform/render/render.go) passes
   the platform buffer and request data to the generated root component.
2. At build time Vue compiles each template to its SSR render function. The
   [generator](packages/compiler-vue/src/index.ts) parses that function as an AST,
   translates supported operations into Go and [links and formats each file](packages/compiler/go/gofiles/main.go). Vue controls whitespace,
   escaping of static text, fragment markers and conditional comments. Keep Vue's
   compiler and runtime pinned together because the generator depends on the
   emitted helper calls.
3. After editing shared sources, run `npm run generate:playground` for the playground or
   `npm run generate:dashboard` for the dashboard. Generation updates
   changed files and removes obsolete compiler output. Use `npm run check:playground:generated`
   or `npm run check:dashboard:generated` to report missing, changed and obsolete
   files without writing to `dist-go/`. Go tests can use the generated packages without Vite or Node.

### Supported TypeScript

The following constraints apply to native code in `*.go.ts` and `*.go.vue`.
Regular TypeScript files and browser handlers can use JavaScript APIs and Vite tooling.

- Use `<script setup lang="ts">` with `defineProps<T>()`. The type can be an
  inline record, a local type alias or a named import. Declare types and helpers
  before use. The project registers each shared module explicitly.
- Define named records with non-generic object type aliases, for example
  `type Book = { title: string }`. The native compiler enforces
  mutation restrictions regardless of TypeScript's optional `readonly` annotations.
  Class declarations, class expressions and constructor calls are forbidden.
  Put behavior in separate functions.
- Declare events with `const emit = defineEmits<T>()` and call `emit(...)` in
  [browser handlers](#browser-handlers-in-shared-components) or directly in the template.
- Supported values include strings, booleans, numbers, records, arrays of records or scalars
  and optional fields. Only records can be nullable. The compiler maps TypeScript numbers to Go
  `float64`. Keep large IDs as strings.
- Use `const`, `ref(initialValue)` and `computed(() => expression)`. Read refs with
  `.value` in setup. Template bindings unwrap automatically. Computed values
  are lazy and local to each component render.
- Local and shared functions take typed parameters. Use an expression body or a
  block with optional leading `const` bindings, an optional early return and
  a final return. Examples include
  string formatting, arithmetic, ternaries and the record filter in
  [visibleBooks](apps/playground/src/core/reading.go.ts). Filter predicates must be
  single-parameter expression arrows. Shared modules can export record types,
  pure functions, queries, [sequential loaders](#sequential-async-loaders),
  [parallel groups](#parallel-loaders) and [deadlines and delays](#deadlines-and-delays).
  Transitive imports are unsupported.
- Native expressions support a small selection of standard JS operations, including
  string and array `.length` and record-array `.filter()`. Calls such as
  `.toUpperCase()`, `.toFixed()` and `Date.now()` fail native compilation.
  Use the paired helpers below for formatting.
- General mutation and arbitrary library calls fail compilation. For top-level
  `await`, follow the [async setup rules](#async-component-setup).
  An immediate watcher may initialize an empty ref as described below.
  Run `npm run typecheck:playground` for Vue's full type checks and `npm run test:compiler`
  for [executable setup tests and rejection cases](packages/compiler-vue/tests/setup.test.ts).

### Pinia stores

Use a store when multiple components need the same state. For example, the
[playground counter](apps/playground/src/components/Counter.go.vue) logs
two minutes and the [reading page](apps/playground/src/pages/%5Bshelf%5D/index.go.vue)
updates its progress bar. Both call `useCounterStore()`. The parent keeps
its display settings local.

Put one [Pinia Setup Store](https://pinia.vuejs.org/core-concepts/#setup-stores)
in each `src/stores/*.go.ts` file and register it in the generator's `modules`
map. Use a unique literal ID. The compiler rejects Option Stores.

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
  as in [AssetLedger.go.vue](apps/dashboard/src/components/AssetLedger.go.vue).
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

The [compiler](packages/compiler-vue/src/pinia.ts) generates a typed
[Go store](apps/playground/dist-go/stores/counter.ts.go) with a call to the
[Pinia runtime](go-forks/pinia/pinia.go). The render buffer owns one root. Multiple
components share a store within that render. Concurrent requests have
independent state and getter caches. A failed component boundary discards
stores first used in its abandoned subtree.

#### Loading a store before rendering

The [portfolio store](apps/dashboard/src/stores/portfolio.go.ts) returns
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

The [dashboard middleware](apps/dashboard/src/middleware/portfolio.global.go.ts)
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
[InitializePortfolioStore](apps/dashboard/dist-go/stores/portfolio.ts.go)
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
[Browser startup](packages/platform/src/index.ts) restores
`pinia.state.value` before component setup, following
[Pinia's SSR hydration guidance](https://pinia.vuejs.org/ssr/#state-hydration).
The same guard runs on hydration and skips the loader. On the client-only
route it loads the initial portfolio before mounting. Pinia plugins and subscriptions are outside the shared subset.

### Browser handlers in shared components

Declare a browser handler with `const increment = $clientOnly(() => { ... })`
in `*.go.ts` or `<script setup>` in `*.go.vue`. This compile-time macro needs
no import. Vite unwraps the callback without running it. The function keeps
its parameter and return types. Go and the Node reference build omit the
entire declaration and its exclusive imports.
Both apps include [the macro declaration](packages/runtime/src/macros.ts)
through `@go-ssr/runtime/macros` in `tsconfig.json`.

```vue
<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{ initial: number }>()
const emit = defineEmits<{ change: [value: number] }>()
const count = ref(props.initial)
const doubled = computed(() => count.value * 2)
const history = new Map<number, Date>()

const increment = $clientOnly(() => {
  count.value++
  history.set(count.value, new Date())
  emit('change', count.value)
})
</script>

<template>
  <button @click="increment">{{ count }} sprints · {{ doubled }} min</button>
</template>
```

- **Variables follow their uses.** In this example `count` contributes to
  the HTML, so it stays shared. Only `increment` uses `history`, so its
  initializer runs exclusively in the browser. The same rule applies to
  [dashboard composables](apps/dashboard/src/App.go.vue) and their imports.
  Destructured bindings share one initializer. A shared use of any field
  keeps the whole declaration in SSR.
- **Functions declare their boundary.** Pass one inline arrow or function
  expression to `$clientOnly`. Async callbacks work too. Use a separate
  top-level `const` for each handler, or declare it inside a
  [Pinia Setup Store](#pinia-stores). Unwrapped functions follow the shared
  rules. The [compiler](packages/compiler-vue/src/browser.ts) rejects shared
  access such as `template → total → increment`. It also rejects trailing
  `$` names and standalone `$clientOnly()` calls.
- **Events use plain names.** In shared and client-only Vue components,
  bind `defineEmits` to a separate top-level `const emit` in `<script setup>`.
  Shared components require a type-only declaration. Use
  `@click="emit('clear')"` as in [Comparison.go.vue](apps/dashboard/src/components/Comparison.go.vue).
  Vue's `$emit` shorthand remains forbidden.
- Inline event handlers, browser lifecycle callbacks such as `onMounted` and
  the default slot of `ClientOnly` already run in the browser. They need no
  marker. Ordinary `.vue` widgets and `.client.ts` modules use plain TypeScript.
- Browser-only initializers run during setup, before hydration finishes.
  Wait for `onMounted` or an event to change state that affects the initial HTML.
  Keep browser `await` inside an async function. Unused declarations still
  undergo shared validation. Side-effect-only imports remain shared and
  server-only imports are forbidden in browser code.

### Lazy computed values and immediate watchers

Go creates a [memoized getter](packages/runtime/go/ssr/values.go) for each `computed`. The first
read evaluates the expression. Later reads in that component render reuse the
result, including zero, false or nil. A hidden `v-if` branch incurs no calculation
if nothing else reads the value. Vue handles reactivity in the browser.

Use an immediate watcher when a client ref needs an initial value during SSR
and must update whenever the source changes.

```ts
import { ref, watch } from 'vue'

const source = ref(0)
const next = ref<number>()
watch(source, value => {
  next.value = value + 1
}, { immediate: true })
```

Go evaluates the source once and performs the initial assignment at the
watch call. Browser setup repeats that initialization on hydration and Vue
keeps watching. Use deterministic inputs on both sides.

- Use a ref, computed ref or synchronous zero-argument arrow getter as the source.
- The synchronous arrow callback takes zero or one parameter and assigns a
  single ref's `.value`. Declare it with `ref<T>()` or
  `ref<T | undefined>(undefined)`. Initialize it before other expressions
  reference it. It keeps its optional type, so guard later reads as needed.
- Only `{ immediate: true }` is accepted. Multiple writes, arbitrary side
  effects, previous values, cleanup callbacks and async watchers are unsupported.

### Object, array and prop spread

```ts
const renamed = { ...book, title: 'Revised' }
const visible = [...books, renamed]
```

Objects use shallow Go struct copies. Record literals can also combine
known fields from multiple inputs. Use an explicit type annotation
when constructing a specific named model. A spread source must be present.
Guard an optional array first or use `[...(books ?? [])]`.

- A later optional field cannot overwrite an existing key through object
  spread. Go pointers cannot distinguish a missing key from an explicit
  `undefined`. Choose the fallback yourself, for example
  `{ ...defaults, rating: book.rating ?? defaults.rating }`.
- Arrays need a single scalar or record element type. Spread allocates new
  backing storage and preserves source order. Record elements are immutable
  values in Go. Object identity comparisons, sparse arrays, arbitrary
  iterables, rest patterns and function argument spread are unsupported.
- Use `<Row v-bind="row" :title="title" />` to expand a typed record.
  Declared props go to the child. Other supported attributes follow Vue
  fallthrough rules, including class and style merging. Later explicit
  bindings override earlier props. Guard optional records before binding them.
- Native code expands named fields in declaration order. TypeScript index
  signatures such as `[key: string]: unknown` cause a compilation error even
  when the record also declares named fields. Project dynamic input onto
  a record with explicit fields before rendering.

### Missing fields and null

Use a required field for a value that always exists in the normalized model.
Use `?` when absence has meaning. A Go nil pointer represents one absence state
per declaration. The JSON tag determines whether the key disappears or carries
an explicit null.

| Shared declaration | Generated Go | Missing JSON input | JSON output for absence |
| --- | --- | --- | --- |
| `rating: number` | `float64` | Zero | `"rating": 0` |
| `rating?: number` | `*float64` | Undefined | Key omitted |
| `category: Category` | `*Category` | Error | Required object |
| `category?: Category` | `*Category` | Undefined | Key omitted |
| `category: Category \| null` | `*Category` | Null | `"category": null` |
| `books: Book[]` | `[]Book` | Empty list | `"books": []` |
| `books?: Book[]` | `*[]Book` | Undefined | Key omitted |

Incoming scalar null follows the same rules as a missing scalar. Required
strings and booleans default to `""` and `false`. Optional scalars and optional
objects normalize incoming null to absence. Explicit zero, false, empty strings
and empty arrays all survive serialization. Use `| undefined` for the same
absence representation as `?` at the JSON boundary. The compiler rejects
nullable scalars, nullable arrays, and combining `?` with `| null`.
Array elements cannot be null. A present pointer to a nil slice serializes as
an empty list.

```vue
<p>{{ category?.name ?? 'Uncategorized' }}</p>
<p>{{ books === undefined ? 'Loading' : 'Loaded' }}</p>
<li v-for="book in books ?? []" :key="book.id">{{ book.title }}</li>
```

Simple `?.` field reads and optional lengths are supported. An absent list
renders zero iterations in `v-for`. Use `??` for a lazy fallback. An absent
scalar interpolates as empty text, omits an ordinary bound attribute and
becomes the word `undefined` in a JavaScript template string. Vue casts
absent Boolean component props to false. Nested record fields retain their
missing state.

Native rendering accepts typed Go models directly. JSON conversion occurs at
input and hydration boundaries. The [generated structs](apps/playground/dist-go/core/reading.ts.go)
use ordinary typed fields and JSON tags. Use [`ssr.UnmarshalFresh`](packages/runtime/go/ssr/record.go)
when decoding a new payload into a record, especially when reusing a destination.

```go
var book core.Book
if err := ssr.UnmarshalFresh(data, &book); err != nil {
    return err
}
```

Decoding starts from zero and replaces the destination only on success.
Scalar-only records use Go's standard decoder. Calling `json.Unmarshal`
directly on a reused scalar record can retain fields from the previous payload.
Containers keep specialized handling for arrays and required objects.
All declared hydration fields are public. The
[Node preview](apps/playground/platform/entry-server.ts) selects and normalizes the
same reading-list fields explicitly. Keep it in sync when the model changes.

### Control-flow narrowing

Guard an optional scalar explicitly so zero, false and empty strings remain
valid values. Optional objects, nullable objects and optional arrays can be
tested directly. An empty array passes the presence check.

```vue
<small v-if="book.rating !== undefined">{{ formatFixed(book.rating, 1) }}</small>
<p v-if="category">{{ category.name }}</p>
<p v-if="books && books.length > 0">{{ books.length }} results</p>
```

The compiler tracks the tested binding through `v-if`, `v-else-if`, `v-else`,
ternaries, early returns, negation and short-circuit conditions. A guarded
read compiles to a Go pointer check and, for scalars and arrays, a dereference.
Use `===` or `!==` with the field's declared absence value. Outside a condition,
`&&` and `||` require boolean operands because JS returns one of the operands.

```ts
const ratingLabel = (book: Book): string => {
  const hasRating = book.rating !== undefined
  if (!hasRating) return 'Unrated'
  return formatFixed(book.rating, 1)
}
```

In TypeScript, prefer an inferred `const` guard on a stable value such as a
parameter or a readonly field. In the template write the test directly.
The installed `vue-tsc` can lose the connection between a setup boolean
and its source field across the template boundary. A call may return a
different value on the next invocation, so assign it to a local `const`
before testing and using it. Non-null assertions and render-time mutations
are rejected.

`v-show` renders its children even when hidden. Use `v-if="category"` to
guard `category.name`, or use `category?.name` inside a hidden element.

### Deterministic formatting

Import named helpers from `@go-ssr/runtime/format` in setup or a registered
shared module. These [JavaScript functions](packages/runtime/src/format.ts) have
[native Go implementations](packages/runtime/go/ssr/format.go) and [cross-runtime tests](packages/compiler-vue/tests/format.test.ts).

| Call | Contract |
| --- | --- |
| `formatNumber(n)` | JavaScript number spelling, including exponent thresholds and zero for negative zero |
| `formatFixed(n, digits)` | JavaScript `toFixed` rounding for 0–6 integral decimal places. Invalid precision yields an empty string |
| `formatUTC(epochMillis)` | ISO UTC timestamp with milliseconds, for integral Unix milliseconds in years 0001–9999. Invalid input yields an empty string |

Supply time and random data through the public state. Native expressions cannot call
the system clock, random generators or locale-dependent formatters. See the
rating in [BookRow.go.vue](apps/playground/src/components/BookRow.go.vue) for a live example.

### Module boundaries

| Module | Examples | Allowed project imports |
| --- | --- | --- |
| Native shared | `App.go.vue`, `reading.go.ts` | Other registered native sources, supported Vue APIs, [Pinia stores](#pinia-stores), paired runtime helpers and the [Vuetify subset](#native-vuetify-subset) |
| [Browser-only bindings](#browser-handlers-in-shared-components) | `increment`, `history` | Shared and client modules, browser dependencies |
| [Browser-only Vue](#client-only-components) | `DashboardDialog.vue`, `PrintList.vue` | Shared and client modules, browser dependencies and other plain Vue components within this subtree |
| Ordinary shared JS | `app.ts` | Shared modules including native sources and ordinary JS libraries |
| Client only | `entry-client.ts`, `*.client.ts`, `client/` | Shared and client modules, browser dependencies |
| Server only | `entry-server.ts`, `*.server.ts`, `server/` | Shared and server modules, Node dependencies for the reference build |

Use `import type { Book } from '../core/reading.go'` for `reading.go.ts` and
`import BookRow from '../components/BookRow.go.vue'` for the component.
Project components rendered on the server must end in `.go.vue`. Plain
`.vue` components enter the app through a `ClientOnly` default slot.
TypeScript opts into native compilation with `.go.ts`.
Register each SSR input in [generate.mjs](apps/playground/platform/generate.mjs).
Use plain TypeScript for platform code such as [app.ts](apps/playground/platform/app.ts).

Both the native compiler and the
[Vite plugin](packages/compiler-vue/src/boundaries.ts) check imports. Re-exports,
side effects, type-only imports and literal dynamic imports follow the same
rules. Move common types into a shared file. Native sources require literal
module paths and reject `import.meta.glob`. For ordinary files, dynamically
constructed imports can only be checked when Vite resolves them. These checks cover project source and
build outputs. They are not a sandbox for third-party packages.

### Client-only components

Use a [browser handler](#browser-handlers-in-shared-components) in a shared
component when its initial HTML should render on the server. For a component
that only runs after mount, write ordinary Vue in a plain `.vue` file. The
[reading list](apps/playground/src/pages/%5Bshelf%5D/index.go.vue) imports
[PrintList.vue](apps/playground/src/components/PrintList.vue) this way.

```vue
<script setup lang="ts">
import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
import PrintList from '../../components/PrintList.vue'

defineProps<{ listTitle: string }>()
</script>

<template>
  <ClientOnly>
    <PrintList :list-title="listTitle" />
    <template #fallback>
      <button type="button" disabled>Print list</button>
    </template>
  </ClientOnly>
</template>
```

- In a shared `.go.vue` file, use a relative default import and render the
  plain component as a tag in the default slot of the [runtime wrapper](packages/runtime/src/ClientOnly.go.vue).
  A plain component can have its own plain Vue children, browser libraries and
  reactive state. Use the same [emitter binding](#browser-handlers-in-shared-components)
  as in shared components. Plain components need no registration in `generate.mjs`.
- The [compiler](packages/compiler-vue/src/browser.ts) rejects references to that
  component in shared markup, `#fallback`, scripts and event expressions.
  The [Vite plugin](packages/compiler-vue/src/vite.ts) also checks the resolved
  imports, including platform entry points.
- Both server builds remove the default slot and its exclusive imports.
  The servers render the fallback or an empty fragment. Vue hydrates that
  output first, then mounts the default slot. A static import still loads
  eagerly in the browser.

Use the [Vite configuration](apps/playground/vite.config.ts) to pass
`boundaries.api.componentIdGenerator` to Vue. This keeps scoped CSS IDs based
on the original file across all three builds.

### Supported templates

The subset includes static HTML, escaped interpolation and `v-text`, named attributes,
boolean bindings, conditional branches, loops over arrays and literal objects,
and registered child components with explicit props. Expressions support typed
field access, length, boolean logic, strict comparisons and optional string
fallbacks. Vue handles browser events. Arbitrary methods and dynamic attribute
names fail generation. Direct SVG bindings preserve names such as `:viewBox`
and `:gradientUnits`. Root fallthrough and object bindings use Vue's merged
attribute rules. Use `class` or `:class`. Shared templates reject `className`.

**Use `v-html` only with trusted markup.** Both renderers insert the string
verbatim without sanitizing it. Keep service responses and user input in
escaped interpolation or `v-text`. A native element can have one plain
`v-html` binding to a string or optional string, with no children, `v-text`
or `v-model`. A missing optional string renders empty content.

### Forms, loops and styling

- Bind native inputs, textareas and selects to a simple field path with
  `v-model`. Use a writable ref for interactive state. The [Go runtime](packages/runtime/go/ssr/forms.go)
  renders initial values, checked flags and selected options. Vue handles edits
  and the `.trim`, `.number` and `.lazy` modifiers after hydration. Component
  models, file inputs and object-valued choices are outside this subset.
- A textarea can also take a `:value` binding or a typed `v-bind` record.
  Go writes the escaped initial value between the tags. A missing record
  key keeps the fallback text and an explicit empty string clears it.
- Use a boolean for one checkbox or a scalar array for a checkbox group or
  multiple select. Explicitly type an empty selection such as `ref<string[]>([])`.
  Radio buttons and options compare scalar values using Vue's string conversion,
  so a numeric model can select an option with a matching string value.
- Arrays support `v-for="(book, i) in books"` and shallow field aliases such as
  `v-for="({ title: name }, i) in books"`. Indices start at zero. The three
  aliases in `v-for="(value, key, i) in { first: a, second: b }"` require a
  literal object with unique identifier keys and one scalar value type.
  Go maps and decoded records do not guarantee the original JS key order.
- A nonnegative integer literal in `v-for="(n, i) in 3"` gives values 1–3
  and indices 0–2. Dynamic numeric bounds are unsupported.
- Vue handles `v-once` and `v-memo="[name, other]"` in the browser. The initial
  render supports plain cache hints with a list of binding names.
- Vue lowers `Transition`, `KeepAlive` and `TransitionGroup` with a static
  tag or fragment to their initial markup. Slots inside transitions use
  Vue's inner markers. Dynamic group tags remain unsupported.
- `v-show` accepts a condition and merges `display:none` into the existing style
  when hidden. The browser keeps the element in the DOM.
- Use `<style scoped>` and `:slotted(...)` as in [ReadingCard.go.vue](apps/playground/src/components/ReadingCard.go.vue).
  Vite builds the stylesheet. The native compiler uses the same production
  hash of the project-relative filename and full SFC source. Register paths
  relative to the Vite root and regenerate Go after CSS edits. Custom scope ID
  generators are unsupported. Shared SFCs forbid CSS `v-bind()`. Use
  `:style="{ '--accent': accent }"` and `color: var(--accent)` instead.

### Composing components

- Select an imported component with `<component :is="weekly ? WeeklyNote : ScenarioNote" />`.
  A `const` or `computed(() => props.weekly ? WeeklyNote : ScenarioNote)`
  can also name the choice. The compiler checks both branches and emits Go
  calls for each. Inline conditions also accept `null` and a small set of
  literal native tags such as `button` and `section` in unscoped SFCs.
  Arbitrary strings, runtime registries and prebuilt VNodes are unsupported.
- `<Teleport to="#comparison-status">` leaves markers in the main page and
  writes ordered fragments into `out.Teleports()`. Disabled Teleports render
  inline and still need target anchors. Provide a dedicated container outside
  `#app` in the HTML shell for each allowed selector. The dashboard rejects
  unknown destinations before sending the page.

- [ReadingCard.go.vue](apps/playground/src/components/ReadingCard.go.vue) renders the default slot
  and two named slots. [index.go.vue](apps/playground/src/pages/%5Bshelf%5D/index.go.vue) supplies the list,
  heading and filter button. Slot expressions use the parent's bindings. Use
  `<template #actions v-if="enabled">` to conditionally provide a slot or
  `v-if="$slots.actions"` to check its presence. An unscoped outlet may select
  a declared slot with a string expression in `:name`.
- Pass data from a child with `<slot name="row" :asset="asset" :index="i"/>`.
  The parent can read `#row="props"` or destructure `#row="{ asset: item, index }"`.
  The [compiler](packages/compiler-vue/src/slots.ts) infers a typed Go callback
  per scoped slot. `<slot v-bind="record" />` also works for a known record.
  `<template v-for="item in items" #[item.symbol]="{ amount }">` can provide
  a callback for each symbol to `<slot :name="item.symbol" :amount="amount" />`.
  Computed names require one common field order and type signature. Keep
  dynamic scoped outlets separate from static outlets. Nested patterns,
  defaults and rest are unsupported.
  A string array can test selection with `selected.includes(item.symbol)` using
  the one-argument form.
- The [slot runtime](packages/runtime/go/ssr/slots.go) preserves Vue's fragment comments. Missing
  slots and comment-only branches select fallback content. A standalone
  interpolation that produces an empty string still supplies content.
- Undeclared attributes fall through to a single root element or component.
  Multiple roots receive no automatic attributes. Use
  `defineOptions({ inheritAttrs: false })` with `v-bind="$attrs"` to choose
  a different target. Typed records also support [object binding](#object-array-and-prop-spread).
- The [attribute runtime](packages/runtime/go/ssr/attrs.go) keeps source order. Later attributes
  override earlier ones, classes combine and later style properties win on
  matching keys. Templates accept class strings, boolean maps and nested arrays,
  plus style strings, arrays and literal objects with string or numeric values.
  Use unique keys within each class or style object. The compiler rejects
  duplicate keys and the special object literal key `__proto__`.
  CSS custom properties keep their case. These forms apply to template bindings.
  General object and array expressions in shared TypeScript remain limited.

## What must match

- [index.go.vue](apps/playground/src/pages/%5Bshelf%5D/index.go.vue) uses typed props, a computed list,
  a nested component, conditional content and a client-side filter. The Go version
  renders the initial unfiltered state. Vue takes over interactivity in the browser.
- [Compiler tests](packages/compiler-vue/tests/compiler.test.ts) build and run a separate
  template against Vue SSR and check that unsupported templates fail compilation.
  Run them with `npm run test:compiler`.
- [SSR parity tests](packages/compiler-vue/tests/ssr-parity.test.ts) compare generated
  Go HTML and Teleport targets with Vue 3.5.48 for 359 templates across four input states.
  Run `npm run test:parity` for the comparisons and offline mapping checks.
  See [Maintaining the matrix](ROADMAP.md#maintaining-the-matrix) to verify
  the inventory against a Vue checkout or update it for a new release.
- [Inputs](tests/fixtures) are JSON. [Expected HTML](tests/expected) is the exact
  UTF-8 output of Vue's renderToString, without the page shell or trailing newline.
  Preserve the fragment and conditional comments. Review any changes to these files
  against the pinned Vue renderer before accepting them.
- [Go tests](apps/playground/platform/render/render_test.go) and [Vue tests](tests/reference.test.mjs)
  compare output with those files. Run `npm run test:go` independently of Vite.
- [Browser tests](tests/hydration.test.mjs) compare both HTTP responses to live Vue
  output. They check that only the client-only fallback is replaced after hydration,
  then exercise the filter, form controls, print action, scoped styles and the
  shared Pinia counter and parent progress bar. They also check that script-like text remains
  data. The fixtures cover missing, null and empty authors, an empty list, escaped
  attributes, Unicode and large string IDs.

## Benchmarks

### Sequential and parallel data loading

Run `npm run bench:loaders` from the repository root. Allow about three minutes.
The [loader benchmark](tests/loaders/README.md) measures the generated Go
loaders for Overview. Both use the same two HTTP queries, deadlines, recovery
and snapshot code. The comparison covers two cases on the sample service,
one with no added latency and one with waits of 20 ms for the summary and
10 ms for the chart.

- Each load includes both upstream calls and JSON processing. The runner
  compares the state and rendered HTML before timing. A timeout, partial
  snapshot or unexpected query count fails the run.
- Compare complete loads per second, p50, p95 and p99 latency and peak
  concurrent service requests at 1, 4, 16 and 64 workers. The service and
  workers share one Go process with `GOMAXPROCS=4`.
- A separate [Go benchmark](packages/runtime/go/routine/parallel_test.go) runs the same two
  deadline scopes with immediate tasks. It reports elapsed time, allocated
  bytes and allocations per pair, isolating the cost of parallel execution.

### HTTP requests per second

Run `npm run bench:dashboard` for the [dashboard benchmark](tests/rps/dashboard.mjs).
Allow about 6½ minutes after the builds. It compares a single production
Node process running Vue and Vuetify SSR with the native dashboard binary
using `GOMAXPROCS=4`. Both render Overview (`/`), Holdings (`/holdings`),
Watchlist (`/watchlist`) and Transactions (`/transactions`) from the same
eight-position portfolio. Only Overview includes the six-month chart.
Each request includes fresh SSR, serialization of the
hydration payload, page assembly and HTTP transfer. Fixture data and chart
coordinates are already in memory. A [benchmark-only loader](apps/dashboard/platform/benchmark.go)
keeps the separate service out of both timing windows. HTML is never cached.

The [shared runner](tests/rps/http.mjs) verifies identical full response
bodies before timing. The dashboard uses 1, 4, 16 and 64 connections and
the same loopback client, warmup, alternating order and median reporting
as the playground below. Neither benchmark loads browser assets or includes
TLS, compression, external data access or browser hydration.

Run `npm run bench:playground:rps` from the workspace root. Allow about 2½ minutes after
the builds. The [runner](tests/rps/bench.mjs) compares one production Node process
with one generated Go server using `GOMAXPROCS=4`. That limits simultaneous Go
execution. The runtime can use additional OS threads for I/O. A separate
[load generator](tests/rps/main.go) on the same machine also uses at most four
Go execution slots.

- Both benchmark handlers call the playground renderers on every request.
  Decoded data and the serialized hydration state are prepared once for both.
  Timing includes SSR, page assembly and HTTP response transfer. It excludes
  disk reads, JSON serialization, TLS, compression and browser assets.
- The runner compares the full page bodies byte for byte before loading each
  size (3 and 1,000 books). HTTP errors, mismatched lengths and timeouts fail the run.
- Each client keeps one request in flight per HTTP/1.1 keep-alive connection on
  loopback. The runner tests 1, 16 and 64 connections, alternating server order.
  Each round has a one-second warmup and a three-second measurement window.
- The table shows medians across three rounds for RPS and each latency percentile
  in milliseconds. Latency ends when the client has read the complete response.
  Both the client and server consume local CPU, so these results depend on the host.

### Rendering only

Run `go test -run '^$' -bench BenchmarkPublicStateJSON ./apps/playground/platform/render`
to measure decoding and encoding the three-book fixture separately from rendering.

Run `npm run bench:playground` to compare [Go](apps/playground/platform/render/render_test.go) and
[production Vue SSR](tests/bench.mjs) on 0, 3 and 1,000 books. Both start with
decoded inputs and produce the application HTML string. The 1,000-row input cycles
through the reading fixture with unique IDs. Vue creates an app per render. Go
calls a specialized function with a local buffer. Go also reports allocations.

These measurements exclude data loading, HTTP, page assembly, JSON serialization
and browser hydration. They measure the generated playground renderer. Use
repeated runs on the same machine when evaluating changes.

## Compiler direction

The [Go runtime](packages/runtime/go/ssr) supports the operations used by these fixtures, including
escaping, static attribute names and Vue hydration markers. StringLen counts UTF-16
code units for valid UTF-8. The [value runtime](packages/runtime/go/ssr/values.go) represents
optional fields with Go pointers. See [field semantics](#missing-fields-and-null).

Shared TypeScript stays limited to simple presentation logic. Browser behavior and Go services stay
in separate modules. Use one typed client contract with a Go implementation during
SSR and a JS implementation for browser requests. Serialize the initial result once
so hydration doesn't repeat the request.

Use [sequential loaders](#sequential-async-loaders)
and [parallel groups](#parallel-loaders) for cancellable data loading before
rendering or during [async setup](#async-component-setup). See the [iteration 9
design](ROADMAP.md#iteration-9-design) for the concurrency contract.
