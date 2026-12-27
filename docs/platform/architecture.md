# How go-ssr works

[go-ssr](../../README.md) / [Documentation](../README.md) / [Platform](../README.md#platform)

The [shared TypeScript compiler](../compiler/typescript.md) handles records,
functions and loaders independently of Vue. The [Vue compiler integration](../vue/README.md)
adds component templates, routes and stores. Vue is the first supported frontend
library. [Other frontend integrations are planned](../../ROADMAP.md#frontend-libraries).

## Build and render

One component tree has two build targets. Vite builds the client and the compiler
writes Go source. At request time, the Go handler loads data, renders the matched
page and serializes its public state. Vue restores that state during hydration.

In the playground example, follow a component from [BookRow.go.vue](../../samples/playground/src/components/BookRow.go.vue)
to [BookRow.vue.go](../../samples/playground/.go-ssr/go/components/BookRow.vue.go) or trace the
[HTTP handler](../../samples/playground/platform/main.go) through the [renderer](../../samples/playground/platform/render/render.go).

## Project layout

Shared libraries live in `packages/`. Each library keeps TypeScript in `src/`
and its Go implementation in a sibling `go/` directory. All Go packages use
the workspace [go.mod](../../go.mod).

| Library | TypeScript | Go |
| --- | --- | --- |
| Platform | [Vite, app startup and Node SSR](../../packages/platform-vue/src) | [HTTP, assets, page rendering and traces](../../packages/platform-vue/go) |
| Runtime | [Browser and Node helpers](../../packages/runtime/src) | [SSR](../../packages/runtime/go/ssr), [data](../../packages/runtime/go/data) and [concurrency](../../packages/runtime/go/routine) |
| Compiler | [Shared compiler](../../packages/compiler/src) and [Vue compiler](../../packages/compiler-vue/src) | [Go source linker](../../packages/compiler/go/gofiles) |

[`go-forks/`](../../go-forks) contains native implementations of the parts of
[Vue Router](../../go-forks/vue-router), [Pinia Colada](../../go-forks/colada), [Pinia](../../go-forks/pinia) and [Vuetify](../../go-forks/vuetify)
used by the generated code. The browser uses the upstream npm packages.

## Example projects

The [dashboard and playground](../../samples) demonstrate how to use `@go-ssr/platform-vue` and
`github.com/madeofsun/go-ssr/packages/platform-vue/go`. Each app keeps its business logic in
`src/` and wires it to these libraries in `platform/`.
Keep tooling configuration (`package.json`, `tsconfig.json` and `vite.config.ts`)
at the project root so tools can discover it automatically.

| Sample | Application code | Platform code |
| --- | --- | --- |
| Dashboard | [Vue UI and typed queries](../../samples/dashboard/src) | [Go HTTP server, browser startup, Vue reference and benchmark](../../samples/dashboard/platform) |
| Playground | [Reading list and presentation helpers](../../samples/playground/src) | [Go and Node previews, browser startup and code generation](../../samples/playground/platform) |
| Portfolio service | [Sample data and portfolio selection](../../samples/portfolio-service/src) | [Dataset generation and HTTP server](../../samples/portfolio-service/platform) |

## From request to hydration

The [Vite configuration](../../packages/platform-vue/src/vite.ts) and [generator](../../packages/platform-vue/src/generate.ts)
share one route scanner. Each app registers its root component, routes, global
middleware and optional Vue plugins with [`defineApp`](../../packages/platform-vue/src/index.ts).
The browser restores Pinia and async setup data before mounting. The
[Node reference renderer](../../packages/platform-vue/src/server.ts) uses the same
navigation and stores for middleware and rendering.
Use the `stateScripts` function returned by `renderPage` to include
public Pinia state, successful query data and async setup values.
The browser restores the query cache before running middleware again.
[Shared queries](../data/queries.md#shared-pinia-colada-queries) use a separate
cache for each Go request or Node render.

In Go, [`platform.New`](../../packages/platform-vue/go/server.go) loads the embedded client or
Vite's development shell and returns an HTTP mux. Each [page](../../packages/platform-vue/go/page.go)
owns a fresh SSR buffer. The app can validate input and seed stores between
`Match` and `Navigate`, then pass its generated renderer to `Render`.
An expired request deadline during navigation or rendering calls
`Page.OnError` with `context.DeadlineExceeded`. Without a callback the server
returns HTTP 504. Client cancellation ends the request quietly. Both paths
discard buffered HTML and state.

Put `<!--app-state-->` before `<!--app-html-->` in `index.html`.
The [shell](../../packages/platform-vue/go/shell.go) fills these markers with escaped JSON scripts
and rendered HTML. Place optional Teleport markers such as
`<!--teleport:#comparison-status-->` inside their destination elements after
the app root. See the [dashboard shell](../../samples/dashboard/index.html).

## Where to put app code

Both frontends start their shared component tree at `src/App.go.vue`.
The [playground app](../../samples/playground/src/App.go.vue) passes its books to the
active [route](../vue/routing.md#playground-routing). The [dashboard app](../../samples/dashboard/src/App.go.vue) hosts the
active dashboard page, navigation, refresh status and browser dialogs. Both the browser and
server use that same root component. Use `.go.vue` for shared components
and plain `.vue` for [browser-only components](../vue/client-only.md#client-only-components) inside
`<ClientOnly>`.

| Location | Responsibility | Example |
| --- | --- | --- |
| `pages/` | Compose a complete screen | [index.go.vue](../../samples/playground/src/pages/%5Bshelf%5D/index.go.vue) |
| `middleware/` | Run shared navigation rules before mounting | [portfolio.global.go.ts](../../samples/dashboard/src/middleware/portfolio.global.go.ts) |
| `components/` | Render parts of a screen, including client-only widgets | [AssetRows.go.vue](../../samples/dashboard/src/components/AssetRows.go.vue) |
| `stores/` | Share Pinia state across components | [counter.go.ts](../../samples/playground/src/stores/counter.go.ts), [portfolio.go.ts](../../samples/dashboard/src/stores/portfolio.go.ts) |
| `composables/` | Keep Vue composables that use reactivity or lifecycle hooks | [useNavigation.client.ts](../../samples/dashboard/src/composables/useNavigation.client.ts), [useChartTooltip.client.ts](../../samples/dashboard/src/composables/useChartTooltip.client.ts) |
| `core/` | Define domain models, queries and loaders | [portfolio.go.ts](../../samples/dashboard/src/core/portfolio.go.ts) |
| `utils/` | Format values and build display data | [format.go.ts](../../samples/playground/src/utils/format.go.ts), [portfolioView.ts](../../samples/dashboard/src/utils/portfolioView.ts) |

## Generated files

Both samples discover `src/pages/**/*.go.vue` and `src/middleware/*.go.ts` automatically.
The generator follows static `.go.vue` imports from `src/App.go.vue` and each page.
List other shared TypeScript modules in each project's `platform/generate.mjs`. The
[dashboard](../../samples/dashboard/.go-ssr/go) and [playground](../../samples/playground/.go-ssr/go)
mirror shared sources in `.go-ssr/go/`. For example, `src/pages/holdings.go.vue`
produces [.go-ssr/go/pages/holdings.vue.go](../../samples/dashboard/.go-ssr/go/pages/holdings.vue.go).
Browser-only declarations, ordinary TypeScript, CSS and assets stay out of Go.
The route scanner writes TypeScript declarations to `.go-ssr/typed-router.d.ts`.

Both platform renderers call `vueApp.RenderApp` from `.go-ssr/go/App.vue.go`.
Go treats each subdirectory as a separate package. Import `.go-ssr/go/core`
as `core` for models and loaders. Keep dependencies acyclic by placing types
used by both pages and components in `src/core/`. Commit generated files with
their sources and keep handwritten Go in `platform/`.

Vite writes browser and reference SSR bundles to `dist/client/` and
`dist/server/`. The portfolio service writes `dist/data.json`.
Each project's `embed.go` declares which files to include in its Go binary.
The workspace `dist/` holds executables. Each npm package exports compiled
ESM and TypeScript declarations from its own `dist/`. The packages omit
`src/`, JavaScript source maps and declaration maps. The runtime also ships
[ClientOnly.go.vue](../../packages/runtime/vue/ClientOnly.go.vue) for Vite to
compile. Import it as `@go-ssr/runtime/ClientOnly.go.vue`.

## Compiler direction

The [Go runtime](../../packages/runtime/go/ssr) supports the operations used by these fixtures, including
escaping, static attribute names and Vue hydration markers. StringLen counts UTF-16
code units for valid UTF-8. The [value runtime](../../packages/runtime/go/ssr/values.go) represents
optional fields with Go pointers. See [field semantics](../compiler/typescript.md#missing-fields-and-null).

Shared TypeScript stays limited to simple presentation logic. Browser behavior and Go services stay
in separate modules. Use one typed client contract with a Go implementation during
SSR and a JS implementation for browser requests. Serialize the initial result once
so hydration doesn't repeat the request.

Use [sequential loaders](../data/loaders.md#sequential-async-loaders)
and [parallel groups](../data/loaders.md#parallel-loaders) for cancellable data loading before
rendering or during [async setup](../vue/async-setup.md#async-component-setup). See the [iteration 9
design](../../ROADMAP.md#iteration-9-design) for the concurrency contract.
