# Run the examples

[go-ssr](../../README.md) / [Documentation](../README.md) / [Samples](../README.md#samples)

The [samples directory](../../samples) contains two Vue frontends built with go-ssr.
Start with the [playground](../../samples/playground) to edit a small reading list.
Try the [dashboard](dashboard.md) to trace parallel requests to a sample portfolio API.
Run commands from the repository root. To work in your own project, follow the
[integration guide](../platform/integration.md).

## Install dependencies

The module requires Go 1.26.0 or later and selects Go 1.27.5 as the
preferred toolchain. Use Node 26 (`.nvmrc` selects 26.15.1). Both samples use Vue 3.5.48,
Pinia 4.1.1, Vite 8.4.5 and TypeScript 6.0.3. Keep the Vue compiler and runtime
on the same Vue and TypeScript versions so pnpm resolves one Vue build.
With nvm installed, run `nvm use` in the workspace root before
running npm scripts. Check the active versions with `go version` and
`node --version`. Use a POSIX shell and install dependencies from the lockfile once.

```sh
npx pnpm@10.18.3 install --frozen-lockfile
```

Installation builds all four libraries. Run `npm run build:packages` to rebuild
them once or `npm run dev:packages` to watch them with `tsc`.
Node 26 runs the [shared compiler tests](../../packages/compiler/tests)
and [Vue compiler tests](../../packages/compiler-vue/tests) directly against the compiled libraries.

## Start a dev server

```sh
npm run dev:playground
```

Open the URL Vite prints. Use `npm run dev:dashboard` to try the portfolio demo.
Press Ctrl+C to stop Vite and Go together.

## Sample commands

Run these scripts from the workspace root with `npm run <script>`.

| Task | Playground | Dashboard |
| --- | --- | --- |
| Start development server | `dev:playground` | `dev:dashboard` |
| Type-check | `typecheck:playground` | `typecheck:dashboard` |
| Generate Go | `generate:playground` | `generate:dashboard` |
| Check generated files | `check:playground:generated` | `check:dashboard:generated` |
| Build native server | `build:playground` | `build:dashboard` |
| Preview native server | `preview:playground` | `preview:dashboard` |
| Test one sample | `test:playground` | `test:dashboard` |

## Development servers

Run `npm run dev:playground` and open the URL Vite prints
(normally [localhost:5173](http://localhost:5173/)). Go redirects
`/` to `/reading`. No production build is required.

Try clicking **Log 2 minutes** and changing the button label in
[Counter.go.vue](../../samples/playground/src/components/Counter.go.vue). Vue updates
the button while keeping the sprint count. Reload to see the new label in
Go-rendered HTML with a fresh counter.

Run `npm run dev:dashboard` and open the URL Vite prints. At startup, the Go
server uses the [portfolio service](dashboard.md) on `127.0.0.1:4182`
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

The [Vite plugin](../../packages/compiler-vue/src/dev.ts) serves client modules and
forwards page requests to the [playground](../../samples/playground/platform/main.go)
or [dashboard](../../samples/dashboard/platform/http.go) Go handler.
The [shared Vite preset](../../packages/platform-vue/src/vite.ts) follows the client
entry's imports and adds stylesheet links to the HTML head. This lets the
browser paint the styled page before hydration, including scoped Vue styles.
The dashboard also supplies the initial Vuetify theme in the HTML.

Requests wait during a rebuild so HTML and browser code match. Compiler and Go
build failures appear in the terminal and browser overlay. Fix the source and
save to recover. Stop both processes with Ctrl+C.

Development uses temporary Go files and a build overlay. The checked-in
`.go-ssr/go/` stays unchanged. Before committing shared source changes, run
`npm run generate:playground` for the playground or `npm run generate:dashboard`
for the dashboard. Run `npm run test:dev` to exercise live edits in isolated
copies of both samples.

## Tests and production preview

To run the playground as a standalone Go server, build the binary and start it.

```sh
npm run build:playground
./dist/playground
```

The build regenerates the Go code, bundles the browser assets and compiles the binary.
The server loads embedded public JSON at startup and renders fresh HTML for every request.
For a production dashboard preview, [build and run the dashboard and its API](dashboard.md#production-preview).

To run the workspace tests first, use the commands below. The browser tests use
Playwright Chromium or locally installed Google Chrome.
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
If you skipped the tests, build it first with `npm run build:playground:reference`.

## Local checks

Run `npm run test:local` for formatting, lint, workspace tests, the
[external consumer](../platform/integration.md#local-packages), Go vet and
the race detector. The Go checks include all three sample build tags.
The race detector requires a supported platform and cgo.
Run `npm run test:loaders:race` to check just the generated Go loader fixtures.

Use `npm run test:consumer` to check the packed libraries alone. It uses
a temporary project outside the workspace and installs third-party
dependencies from your configured npm registry. The test starts its own
local registry, so you can leave `npm run dev:registry` running for manual
experiments.

## Code style

Run Oxlint and Oxfmt from the workspace root to check the samples, packages,
scripts and tests. Append a path to target one project, for example
`npm run lint -- samples/dashboard`.

```sh
npm run lint       # Check JavaScript, TypeScript and Vue
npm run lint:fix   # Apply available safe fixes
npm run fmt:check  # Check formatting without writing files
npm run fmt        # Format files in place
```

Use `type` for TypeScript declarations. Reserve `interface` for declaration
merging, such as the [Vue Router augmentation](../../packages/platform-vue/src/index.ts).
For those declarations, disable `typescript/consistent-type-definitions` on
the specific line and explain why merging is needed.

Oxfmt skips Markdown, the lockfile, generated output, JSON fixtures and
expected HTML. Formatting a Vue component with scoped CSS can change its
scope ID. Regenerate the affected app's Go files and [verify the HTML against
Vue SSR](../compiler/api.md#what-must-match) after such changes.
