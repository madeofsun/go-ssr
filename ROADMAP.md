# go-ssr roadmap

[Delivered work](#implementation-plan) · [Planned and deferred work](#deferred-and-excluded-work) · [Support today](#support-today) · [Vue compatibility](#how-we-compare-with-vue) · [Acceptance checks](#acceptance-checks)

## Frontend libraries

Vue is the first supported frontend library. Its [template compiler](docs/vue/README.md)
lets go-ssr translate rendering operations into native Go code at build time.
We plan to add support for other frontend libraries. The integration guides
and compatibility checks currently cover Vue.

## Recent milestones

**Completed** — The six platform milestones and the dashboard integration
are implemented. An existing Go service can render Vue pages, run navigation
loaders and serve Vite assets. The dashboard exercises the full path, from
the initial server request through hydration, navigation and watchlist edits.

**Planned for later** — Support overloaded and generic functions in shared
TypeScript and injections. Prefetch assets for linked routes. Other
[deferred work](#revisit-when-needed) needs a use case or measurements.

The [Iteration 2 plan](docs/itertation-2.plan.md) collects the review
decisions, acceptance criteria and deferred work. See the [milestone history](#where-we-are)
for the execution model and development workflow.

## Direction

- Build the browser application and render Vue in native Go on top of the
  project's existing HTTP server. The host owns the backend. Production SSR
  must run without a JavaScript engine. Node remains useful for builds and tests.
- Keep shared TypeScript focused on presentation. Compile accepted code to native
  Go and give developers a source location when a construct is unsupported.
- Reuse [upstream utilities](docs/compiler/api.md#what-must-match) for work
  the compiler can resolve at build time. Evaluate request data in Go.
  Keep the same TypeScript rules for direct and injected calls.
- Keep standard Vue in the browser. One initial data payload should produce the
  same DOM on both sides without repeating the initial data request.
- Preserve sequential semantics inside each routine. The framework may schedule
  independent work in cancellable scopes with deterministic output. Apply the
  [generated Go safety contract](docs/compiler/typescript.md#generated-go-safety-contract)
  to every accepted program. Reject constructs whose safety the compiler cannot establish.

## Implementation plan

The following milestones are complete for the [supported subset](#support-today).
Each section links to the implementation, a working example or a regression test.

### 1. Project and server integration

The [project CLI](docs/platform/integration.md#start-a-project) generates
Go code and types for routes, layouts, metadata, middleware, configuration
and injections. It also type-checks, builds and previews the app.
Both samples use [native Go SSR with Vite HMR](docs/samples/running.md#development-servers)
through `npm run dev:playground` and `npm run dev:dashboard`.
Builds and tests explicitly include `.go-ssr/go/` because Go skips hidden
directories during recursive package discovery.

[`handlers.Mount(mux)`](docs/platform/integration.md#mount-on-your-go-server)
registers four kinds of routes on the host's Go server.

| Route | Responsibility |
| --- | --- |
| `/__static/` | Serve JavaScript, CSS and application assets built by Vite. |
| `/__data/` | Run middleware and selected navigation loaders for the destination. |
| Exact paths from `public/` | Serve each fixed file at its root path, such as `/robots.txt`. |
| `/` | Render the page when no more specific route matches. |

The host owns API routes, authentication and authorization and can supply
[logging and tracing](packages/platform-vue/go/render_logs.go).
The [installed consumer tests](tests/consumer/install.test.mjs) use a
[standalone fixture](tests/consumer/fixture) in place of a bundled starter.
They cover access checks on both page handlers, type checking before the
first build and hydration against a production Go server.

### 2. Plugins and modules

[Build modules](docs/platform/integration.md#install-a-build-module) register
through `modules`. The project lists shared TypeScript files in `sharedSources`.
Only module setup exposes `addTemplate()`. Modules can also register type
declarations, pages, layouts, middleware, plugins, styles and Vite configuration.
The dashboard installs its
[Vuetify subset](docs/vue/vuetify.md) through the public
[compiler integration API](docs/compiler/integrations.md).

[Runtime plugins](docs/platform/plugin-runtime.md) run once per SSR request or
browser app. Ready plugins start in alphabetical filename order. `dependsOn`
guarantees provider availability, and `parallel` lets independent setup overlap.
On failure, the runtime cancels running siblings and waits for them to finish.
Plugins explicitly [select public hydration state](docs/platform/plugin-runtime.md#select-public-hydration-state).

Plugins read completed providers through `ctx.injections`. Components and
shared composables use the same keys through `$injections`. Paired Go
providers must match the signatures inferred by TypeScript. Direct and
injected calls support optional and default arguments, nullable records,
arrays of records and [recursive types](docs/compiler/typescript.md#recursive-records).
The same recursive type keeps its identity across providers. Async setup and
loaders can await injected services.

[Shared TypeScript](docs/compiler/typescript.md#supported-typescript) supports
object and array patterns, forwarding statically known rest properties and
reassigning initialized task-local variables. Keys and defaults are evaluated
at binding time. Writes through aliases and concurrent writes to captured
variables remain prohibited.

### 3. Queries and mutations

[Pinia Colada](docs/data/queries.md#shared-pinia-colada-queries) shares one
cache across middleware, loaders and components for each request. `useQuery()`
returns refs immediately. Independent reads can overlap, and Go waits for
enabled reads before rendering the component. Use the platform's
`useSuspenseQuery()` to await a result in setup.

Hydration reuses successful and failed results without an initial refetch.
For a cold query, a setup snapshot such as `const initial = status.value`
still sees `pending` on both sides. The template sees the settled refs.
A warm query retains its cached setup value.

`defineQuery` declares a read over GET or JSON POST. A
[`defineMutation` write](docs/data/queries.md#browser-mutations) takes a payload
and runs only in the browser. Autosave and delayed confirmation work without a DOM
event. Applications opt into credentials through a
[request strategy](docs/data/queries.md#host-and-credential-handling).
The host controls access and cross-origin checks. Go creates fresh outbound
requests and only sends credentials selected by the application.

### 4. Pages and rendering

[`<Layout><Page /></Layout>`](docs/vue/routing.md#named-layouts-and-page-state)
selects the default layout when present. Pages can name a different layout
or opt out with `layout: false`. Pathless groups, page keys, KeepAlive and
Suspense support nested views. Independent sibling setup runs concurrently
while HTML, setup data and Teleports retain document order.

[Unhead](docs/vue/routing.md#document-head) supplies `useHead()`,
`useSeoMeta()` and `useHeadSafe()`. Its build-time utilities normalize tags,
expand structured metadata and filter safe entries. Go resolves inline query
reads after prefetch, merges entries in render order and applies string or
function templates to the page title or the shell default.
[Parity tests](packages/platform-vue/tests/head.test.mjs) compare native
output with Vue SSR.

Query errors stay in query state unless the component throws.
[Error boundaries](docs/vue/async-setup.md#component-error-capture) recover
a subtree through `#error` and `clearBoundaryError()`. `retry-on-client`
enables one automatic retry after mount. The browser emits `@error` for new
failures and retains the cause. Go can report the original error to the host.
It joins public messages in `message` and includes `status` and optional
`statusText`. Unhandled failures reach [`Error.go.vue`](docs/vue/routing.md#application-error-page).
Middleware returning `false` produces a 404 on SSR. Explicit errors can
select another status.

### 5. Navigation loaders

Pages register one or more [Vue Router Colada loaders](docs/vue/routing.md#navigation-loaders)
in `meta.loaders`. Lazy pages can also re-export them. On the initial request,
Go runs the matched server loaders directly. They share query definitions
and cache entries with components. Independent reads run concurrently.
A loader can await another loader or use `reroute` to redirect or cancel navigation.

Go tracks the route fields each loader reads, including absent query keys.
Changing an unused input skips the request. Otherwise the browser sends
one request to `/__data/` with a JSON array of affected route names in the
`x-route-loaders` header. The host checks the selection against the matched
route and runs the middleware chain. Navigation waits for the selected reads.

A `server: false` loader leaves its data ref empty through initial hydration
and publishes the browser result after mount. Later navigations wait for it.
[Cancellation tests](packages/platform-vue/tests/navigation-cancellation.test.mjs)
cover duplicate destinations, delayed leave guards and browser history.
Use Colada's `invalidateQueries()` after a write and `refetch()` for a manual read.

### 6. Browser delivery

[Route delivery](docs/vue/routing.md#route-delivery) defaults to async page
imports. The initial HTML preloads matched modules and links their styles
before Vue Router starts. A project can select synchronous imports instead.
[Dashboard measurements](docs/performance/route-assets.md) compare both modes.

Import application assets through Vite. Append `?preload` to an import to
request an explicit hint for an emitted asset such as a hero image. Inlined
assets need no additional request. The build rejects `public/assets/`.

In shared components, `defineAsyncComponent()` is supported only in the
default slot of [`<ClientOnly>`](docs/vue/client-only.md#load-a-component-on-demand).
Widgets can load on interaction or viewport entry. Server-rendered content
hydrates with its route.

### 7. Dashboard integration

All four pages share a [portfolio loader](samples/dashboard/src/loaders/portfolio.go.ts)
and a [persistent layout](samples/dashboard/src/layouts/dashboard.go.vue).
Page or range changes request a new portfolio. Filters and balance visibility
reuse the current entry. Fast responses skip the refresh indicator, and
failed charts or comparison widgets can recover independently.

The [watchlist example](docs/samples/dashboard.md#private-watchlists-on-the-local-dashboard)
persists membership per account in local private mode. Acknowledged edits
survive overlapping navigation. The [dashboard suite](#dashboard-integration-trial)
covers rendering, hydration, history, retries and account isolation.
Production authentication and authorization remain host responsibilities.

## Deferred and excluded work

### Planned for later

- **Function overloads and generic functions.** Resolve each call with the
  TypeScript checker and verify the corresponding Go signature for both
  direct calls and `$injections`.
- **Linked-route asset prefetch.** Support standard and custom links on
  visibility or interaction. The default trigger is undecided. Data prefetch
  remains an explicit Colada choice.

### Revisit when needed

The [Iteration 2 plan](docs/itertation-2.plan.md#deferred-work) records the
conditions for revisiting these items.

| Area | Deferred scope |
| --- | --- |
| Shared values | Runtime-selected keys combined with object rest. Recursive types work with acyclic data. If hydration needs cycles or shared object identity, evaluate a Go encoder compatible with a pinned [devalue](https://github.com/sveltejs/devalue) release and test round trips with `devalue.parse`. |
| Browser delivery | Leave lazy hydration unsupported for now. Measure the benefit of omitting unused Vue Router, Pinia or Pinia Colada code before adding build options. |
| Rendering | Keep imperative Unhead updates and disposal in browser code. Revisit shared `onErrorCaptured()` and server prefetch hooks when the existing boundaries and loaders fall short. |
| Hosting | Page caching, route rules, deployment options, runtime configuration and environment variables. |
| Build modules | Layers, explicit resource overrides, compatibility checks, automatic registration, dependency option overrides, custom compiler transforms and direct Go source generation. |
| Plugins | Lifecycle hooks, central error reporting such as `app:error`, `useState`, higher-level hydration helpers and single-flight mutations. |
| Routing | Inline middleware with route-specific types. Named and global middleware use generic parameter maps. |

**Upstream follow-up** — Keep the Vue Router cancellation wrappers. On a
router upgrade, rerun the [reproduction and regression tests](docs/itertation-2.plan.md#upstream-follow-up)
before considering removal. The current wrappers cover navigation that can
supersede a loader before `beforeEach` runs.

**Outside the plan** — Vue Router, Pinia and Pinia Colada remain the platform
stack. Swappable adapters, component and composable auto-imports, automatic
resource overrides, framework-managed backend endpoints, static site generation,
server components and islands are excluded.

## Where we are

| Iteration | Delivered | Evidence |
| --- | --- | --- |
| 1 · Reference | Vite browser and SSR builds, recorded HTML and browser interaction tests | [Vue playground](samples/playground/src), [fixtures](tests/fixtures), [expected HTML](tests/expected) |
| 2 · Native baseline | Go output buffer, escaping, optional values and an HTTP executable with embedded assets | [Go runtime](packages/runtime/go/ssr), [server](samples/playground/platform/main.go) |
| 3 · Templates | Vue SSR transforms translated into Go, compiler rejection tests and HTTP benchmarks | [Template compiler](packages/compiler-vue/src/index.ts), [RPS runner](tests/rps/bench.mjs) |
| 4 · Setup and parity | Go structs from record types, typed setup locals, pure helpers and a broader comparison against Vue | [Setup compiler](packages/compiler-vue/src/setup.ts), [generated Go](samples/playground/.go-ssr/go), [parity tests](packages/compiler-vue/tests/ssr-parity.test.ts) |
| 5 · Component composition | Default and named slots, fallbacks, attribute inheritance and class and style merging | [Reading card](samples/playground/src/components/ReadingCard.go.vue), [slots](packages/runtime/go/ssr/slots.go), [attributes](packages/runtime/go/ssr/attrs.go), [hydration checks](tests/hydration.test.mjs) |
| 6 · Forms and styling | Native form models, `v-show`, scoped style IDs and additional loop aliases | [Display settings](samples/playground/src/pages/%5Bshelf%5D/index.go.vue), [form models](packages/runtime/go/ssr/forms.go), [scope propagation](packages/runtime/go/ssr/scope.go), [hydration checks](tests/hydration.test.mjs) |
| 7 · Shared language and boundaries | Pointer-backed optional fields and nullable objects, deterministic number and UTC formatting, client-only fallbacks and module checks | [Value rules](docs/compiler/typescript.md#missing-fields-and-null), [paired formatters](packages/runtime/src/format.ts), [boundaries](packages/compiler-vue/src/boundaries.ts), [Vite tests](samples/playground/platform/boundaries.test.mjs) |
| 7.1 · Control-flow narrowing | Presence checks, branch-specific types, short-circuit conditions and inferred constant guards | [Guard rules](docs/compiler/typescript.md#control-flow-narrowing), [compiler](packages/compiler/src/flow.ts), [rating example](samples/playground/src/components/BookRow.go.vue) |
| 7.2 · Lazy initialization | Computed values cached on first use and a synchronous immediate watcher for empty refs | [Setup rules](docs/vue/components.md#lazy-computed-values-and-immediate-watchers), [runtime](packages/runtime/go/ssr/values.go) |
| 7.3 · Immutable construction | Typed object copies, explicit overrides and array concatenation | [Spread rules](docs/compiler/typescript.md#object-array-and-prop-spread), [compiler](packages/compiler/src/spread.ts) |
| 7.4 · Typed prop spread | Expand known fields into props and fallthrough attributes, reject dynamic index signatures | [Compiler](packages/compiler-vue/src/index.ts), [Vue comparisons](packages/compiler-vue/tests/ssr-parity.test.ts) |
| Vuetify demo | Five native component renderers, request-specific dashboard views and browser hydration | [Dashboard](samples/dashboard/src/App.go.vue), [Go renderers](go-forks/vuetify/render.go), [HTML and browser comparisons](samples/dashboard/platform/dashboard.test.mjs) |
| 8 · Unified data client | Typed HTTP GET in Go and JS, request cancellation, initial state reuse and navigation refresh | [Query contract](samples/dashboard/src/core/portfolio.go.ts), [Go transport](packages/runtime/go/data/client.go), [JS transport](packages/runtime/src/data.ts), [sample service](samples/portfolio-service/platform/main.go), [browser tests](samples/dashboard/platform/dashboard.test.mjs) |
| 9.1–9.2 · Context and sequential await | Implicit per-invocation context, typed async functions, nested awaits in sequence and error propagation | [Compiler](packages/compiler/src/loaders.ts), [JS runtime](packages/runtime/src/async.ts), [Go tests](packages/compiler/tests/loaders.test.ts), [Vite tests](samples/playground/platform/boundaries.test.mjs) |
| 9.3 · Error handling | Nested try/catch, typed cancellation and timeout checks, rethrows and synchronous finally | [Error handling](docs/data/loaders.md#recovering-from-loader-errors), [cleanup fixture](tests/fixtures/cleanup.go.ts), [Go cleanup checks](packages/compiler/testdata/loaders_test.go) |
| 9.4 · Parallel groups | Named tasks, typed results, nested scopes, sibling cancellation and cleanup before error propagation | [Usage](docs/data/loaders.md#parallel-loaders), [Go runtime](packages/runtime/go/routine/parallel.go), [JS runtime](packages/runtime/src/async.ts), [shared fixture](tests/fixtures/parallel.go.ts) |
| 9.5 · Deadlines and delays | Cancellable sleep, typed timeout callbacks, inherited cancellation and recovery in a live parent | [Usage](docs/data/loaders.md#deadlines-and-delays), [Go runtime](packages/runtime/go/routine/time.go), [JS runtime](packages/runtime/src/async.ts), [shared fixture](tests/fixtures/timers.go.ts) |
| 9.6 · Concurrency safety and diagnostics | Reject shared writes and detached callbacks, highlight the offending source and suggest a fix | [Guide](docs/data/loaders.md#concurrency-safety-and-diagnostics), [safety checks](packages/compiler/src/safety.ts), [diagnostics](packages/compiler/src/diagnostics.ts), [race fixture](packages/compiler/testdata/parallel_test.go) |
| 9.7 · Dashboard integration | Parallel Overview queries, per-query deadlines, partial SSR, hydration and chart-only retry | [Shared loader](samples/dashboard/src/core/portfolio.go.ts), [Go tests](samples/dashboard/platform/parallel_test.go), [browser tests](samples/dashboard/platform/dashboard.test.mjs) |
| 9.8 · Loader benchmarks | Sequential and parallel throughput, latency, peak service concurrency and scheduling costs | [Results and methodology](tests/loaders/README.md), [HTTP benchmark](tests/loaders/measure.go), [runtime overhead](packages/runtime/go/routine/parallel_test.go) |
| Integration trial | Finite component choices, named slot loops, transition outlets, Teleport targets and async setup under Suspense | [Dashboard comparison](samples/dashboard/src/components/Comparison.go.vue), [async setup](docs/vue/async-setup.md#async-component-setup), [Vue matrix](tests/vue-ssr.md) |
| Sample storage | Seed a local bbolt database on startup and read consistent snapshots over HTTP | [Storage](samples/portfolio-service/platform/api/store.go), [restart tests](samples/portfolio-service/platform/api/store_test.go) |
| Pinia integration | Setup Stores for the counter and portfolio, typed async initialization, request isolation and hydration | [Compiler](packages/compiler-vue/src/pinia.ts), [Go runtime](go-forks/pinia/pinia.go), [counter](samples/playground/src/stores/counter.go.ts), [portfolio](samples/dashboard/src/stores/portfolio.go.ts) |
| 10 · Developer workflow | Native Go SSR in both samples, Vue HMR, server rebuilds and compiler diagnostics | [Vite plugin](packages/compiler-vue/src/dev.ts), [playground test](samples/playground/tests/dev.test.mjs), [dashboard test](samples/dashboard/tests/dev.test.mjs) |
| Platform integration | Typed projects, build modules, request-scoped plugins and mountable Go handlers | [Host integration](docs/platform/integration.md), [plugin tests](packages/platform-vue/tests/plugins.test.mjs), [installed consumer](tests/consumer/install.test.mjs) |
| Rendering and navigation | Colada hydration, page and layout composition, Unhead, local recovery, batched loaders and matched route assets | [Query tests](packages/platform-vue/tests/queries.test.mjs), [head comparisons](packages/platform-vue/tests/head.test.mjs), [navigation tests](packages/platform-vue/tests/navigation.test.mjs), [delivery measurements](docs/performance/route-assets.md) |
| Dashboard and compiler follow-up | Private watchlists, persistent layout, local rebinding, recursive records and typed injected calls | [Dashboard guide](docs/samples/dashboard.md), [setup tests](packages/compiler-vue/tests/setup.test.ts), [provider tests](packages/platform-vue/go/plugins_test.go) |

## Support today

Each row describes the tested or implemented subset. An entry in the right column
is outside the current contract. Some unsupported cases already produce errors.
Others still need explicit diagnostics.

| Area | Works today | Missing or limited |
| --- | --- | --- |
| Components | Imported components, finite `:is` choices including computed selectors, literal HTML tags, explicit props and single-root attribute inheritance | Arbitrary string lookup, raw VNodes, recursive component trees and general runtime prop resolution |
| [Vuetify 4.4.1](docs/vue/vuetify.md#native-vuetify-subset) | Named imports of `VBtn`, `VCard`, `VChip`, `VAvatar` and `VTable` with default slots | Fixed variants and theme, no native dialogs or arbitrary Vuetify props |
| Slots | Default and static named slots, fallback content, conditional registration, forwarding, typed scoped slots, computed names, `v-for` slot declarations, record bindings, transition outlets and `v-if="$slots.name"` | Computed keys require a common props shape. Dynamic scoped outlets must be separate from static outlets |
| Templates | Static text, escaped scalar interpolation and `v-text`, explicit `v-html` for trusted strings, SVG attribute casing including merged attributes, nested and void elements, multiple roots, hydration markers | Array and object display, custom directives and full SVG or custom element semantics |
| Attributes | Named bindings, boolean flags, enumerated `hidden`, ARIA, optional scalars, typed `v-bind="record"`, reserved key and ref omission, `inheritAttrs: false` and `v-bind="$attrs"` | Dynamic keys, individual `$attrs` reads and ambiguous optional overrides |
| Class and style | Merged strings, literal arrays and objects, boolean class maps, numeric styles, camelCase keys and CSS custom properties | `className` is forbidden. Computed keys, arbitrary object expressions, full CSS parsing and style fallback arrays per property |
| Branches and loops | Boolean branches, object and optional array presence checks, nested loops, integer literals, fragments, array indices, shallow record destructuring and value/key/index aliases on literal objects | Implicit optional scalar truthiness, dynamic object iteration, dynamic numeric ranges, string iteration, arbitrary iterables and nested destructuring |
| Form models | Text inputs, textareas, radio buttons, checkboxes, single and multiple selects, dynamic input types and scalar choices | Component models, file inputs, object-valued choices, sets and arbitrary object spreads |
| UI and CSS | Browser events, hydrated controls, `v-show`, `v-once`, simple `v-memo`, initial Transition, KeepAlive and static TransitionGroup markup, scoped styles, child root IDs forwarded `:slotted()` selectors and Teleport with separate target output | SFC CSS `v-bind()` is forbidden. Custom scope ID generation, dynamic group tags and automatic shell target discovery |
| [Interactive shared components](docs/vue/client-only.md#browser-handlers-in-shared-components) | `const handler = $clientOnly(() => { ... })` for browser functions, variables inferred from use, typed `const emit = defineEmits<T>()`, event handlers, browser lifecycle hooks, browser-only imports and [hydrated counter](samples/playground/src/components/Counter.go.vue) | All project Vue components forbid `$emit`. Shared setup and render paths must still be safe for Go. A shared use keeps the entire variable declaration in SSR. General function-valued SSR props remain unsupported |
| [Vue Router 5.7.6](docs/vue/routing.md#playground-routing) | Both samples use Vue Router to discover `src/pages/**/*.go.vue` for Vite and Go. `Page`, default and named layouts, pathless groups, page keys, KeepAlive, folder indexes, ranked static, required, optional, repeatable and catch-all segments, generated route types, `props: true`, `RouterView`, named links, active classes and browser history | Named views, custom path regexes, direct template access to route queries and custom link slots remain unsupported |
| [Browser delivery](docs/performance/route-assets.md) | Async or sync routes, matched module preloads and styles, imported assets with `?preload` and on-demand `ClientOnly` widgets | No linked-route prefetch or lazy hydration. Shared `defineAsyncComponent()` calls are restricted to the default slot of `ClientOnly` |
| [Navigation loaders](docs/vue/routing.md#navigation-loaders) | `defineColadaLoader`, multiple loaders, nested reads, redirects, cancellation, route dependency tracking and batched requests | Selected reads block navigation. Browser-only loader data becomes available after initial mount. Use Colada for refresh and invalidation |
| [Head management](docs/vue/routing.md#document-head) | Declarative Unhead entries, query-backed metadata, structured SEO, safe filtering, tag ordering and title templates | Entry updates and disposal require browser code |
| [Runtime plugins](docs/platform/plugin-runtime.md) | Shared, paired and client-only providers, explicit dependencies, parallel setup, `$injections` and selected public state | Shared code requires compatible Go providers. Each callable needs one non-generic signature |
| [Navigation middleware](docs/vue/routing.md#navigation-middleware) | Async global, layout and page rules through `definePage`, Go and Vue Router `beforeEach`, optional `from`, repeat execution on hydration, `import.meta.env.SSR`, request-scoped Pinia reads and initialization, Routine cancellation, blocks, redirects and browser leave/update hooks | Inline middleware with route-specific types is deferred. Named and global rules use generic parameter maps. No dynamic registration, `next`, arbitrary shared store writes, `beforeResolve` or `afterEach` compilation |
| [Pinia stores](docs/vue/pinia.md) | Setup Stores in `src/stores/*.go.ts`, `ref`, chained `computed` getters, `storeToRefs`, pre-render `initialize`, actions wrapped in `$clientOnly` and SSR hydration | One store per file. One shared loader per initializer. No Option Stores, render-time writes or subscriptions |
| Props and setup | Type-only `defineProps`, inline and named records, destructured props, forwarding rest with `v-bind`, typed empty refs, lazy `computed` and single-assignment immediate watchers | Runtime prop declarations, general prop coercion, arbitrary watchers and shared state mutation during SSR |
| [Shared TypeScript](docs/compiler/typescript.md) | Typed helpers, optional and default parameters, object and array patterns, task-local `let` reassignment, early returns, ternaries, arithmetic, templates, record filtering, string array `includes` and spread | Overloads, generic functions, runtime keys combined with object rest, property writes, general control flow, arbitrary iterables, argument spread, arbitrary npm code, transitive imports and unrestricted JS coercion |
| Data | Strings, booleans, binary64 numbers, recursive records, arrays of records, optional scalars, objects and arrays, nullable objects, required arrays defaulted to `[]`, simple optional chaining, lazy coalescing, guarded reads, UTF-16 length, paired number and UTC formatting | Cyclic values, arbitrary unions, user-defined type guards and locale-aware formatting. Arrays are always non-nullable. Use strings for large IDs |
| Boundaries | Shared `*.go.vue` components, plain `*.vue` subtrees under [ClientOnly](docs/vue/client-only.md#client-only-components), opt-in `*.go.ts` for TypeScript, shared, client and server import checks and registered package integrations | Partial native coverage per export |
| Requests | [Shared typed queries](docs/data/queries.md#unified-data-client), Go request context, JS abort signals, hydration reuse and browser refresh | Local GET and JSON POST queries, browser-only POST mutations, named record responses. Host-defined access and CSRF policy |
| [Pinia Colada](docs/data/queries.md#shared-pinia-colada-queries) | Shared request cache, cold setup snapshots, success and error hydration, `useQuery()` and `useSuspenseQuery()` | Restricted shared query options and bindings |
| Async | Sequential loaders in `*.go.ts`, implicit context, cancellation, `Routine.run`, `Routine.createContext`, `Routine.CTX().cancelled`, `Routine.parallel`, `Routine.sleep`, `Routine.withTimeout`, recovery, synchronous cleanup and concurrent sibling setup and typed top-level `await` under Suspense with [ErrorBoundary recovery](docs/vue/async-setup.md#component-error-capture) | Loader-to-loader calls stay in one module. Parallel tasks require static names. Use zero-argument async arrows for tasks and timeouts, or `() => Routine.result(load())` for a recoverable task. No arbitrary throws, async cleanup, raw timers, server prefetch hooks, arbitrary Vue error handlers or streaming |
| Tooling | CLI generation, production builds, type checks, registered templates, plugin discovery, generated-source checks, preview, benchmarks and HMR | Full source mapping |

## How we compare with Vue

The [compatibility matrix](tests/vue-ssr.md) tracks 456 cases, including individual rows of parameterized tests, in
Vue 3.5.48's [SSR compiler](https://github.com/vuejs/core/tree/v3.5.48/packages/compiler-ssr/__tests__)
and [server renderer](https://github.com/vuejs/core/tree/v3.5.48/packages/server-renderer/__tests__).
Vue runs the [73 render tests](https://github.com/vuejs/core/blob/v3.5.48/packages/server-renderer/__tests__/render.spec.ts#L64-L66)
in three modes. We count each once under `renderToString`. The two Node.js
stream APIs, `renderToNodeStream` and `pipeToNodeWritable`, are out of scope.
Their 146 repeat runs are omitted from all totals, including exclusions.

| Suite | Passing | Unsupported | Excluded | Total |
| --- | ---: | ---: | ---: | ---: |
| SSR compiler | 117 | 34 | 19 | 170 |
| Server renderer | 120 | 88 | 78 | 286 |
| **Total** | **237** | **122** | **97** | **456** |

Of the 359 cases we target, **237 pass (66.0%)**.

- **Passing** requires a unique [local example](packages/compiler-vue/tests/ssr-parity.test.ts)
  with the same observable behavior. We compile the example to Go and compare
  both the page HTML and each Teleport target byte for byte with the installed Vue renderer. Upstream
  compiler snapshots also check internal JavaScript code generation.
- **Unsupported** includes partially implemented cases and missing equivalent
  tests. For example, the TransitionGroup scope ID example covers both static
  and dynamic tags. Only the static form passes today.
- **Excluded** identifies behavior outside the native template compiler, such
  as handwritten JavaScript render functions, Vue's VNode API and Web Streams.
  This also includes 15 tests for SFC CSS `v-bind()` and five for `className`,
  which shared templates forbid.

Run `npm run test:parity` offline to validate the inventory and run **359 templates
× 4 states = 1436 HTML comparisons**. The 237 mapped examples and 122 additional
regression examples use the same runner. The browser suite separately checks
hydration on three playground fixtures from both servers, direct page loads,
escaped book IDs, retained layout DOM, optional progress filters, hydrated
404 pages, history navigation and Pinia state across routes. The separate
[routing tests](samples/playground/platform/routing.test.mjs) compare native
HTML with Vue SSR for nested outlets and competing route patterns.

### Dashboard integration trial

The [dashboard suite](samples/dashboard/platform/dashboard.test.mjs) compares
Go and Vue/Vuetify HTML for 192 requests covering four routes, six chart
ranges, four filters and both balance visibility settings. It varies the
selected assets and sends eight requests at a time. These checks cover
server output and state isolation. Browser tests separately verify element
identity through hydration, zero initial refetches, partial results, retries,
keyboard and touch controls, simulated trades and history navigation.

[Comparison](samples/dashboard/src/components/Comparison.go.vue) selects an imported note
component with `computed`, projects changes through slots named for each symbol
and sends a live announcement to `#comparison-status` outside the app.
[WeeklyContext](samples/dashboard/src/components/WeeklyContext.go.vue) and
[MonthlyContext](samples/dashboard/src/components/MonthlyContext.go.vue) load
independent performance figures on Holdings. Each has a separate deadline
and retry button in [PerformanceNote](samples/dashboard/src/components/PerformanceNote.go.vue).
Browser checks cover an initial 503 or deadline, fallback hydration without a refetch,
retry, removal during a request, reuse of initial data and a fresh request
after remount.

#### Shared dashboard root

[App.go.vue](samples/dashboard/src/App.go.vue) is the dashboard root for Go,
[Node SSR](samples/dashboard/platform/entry-server.ts) and the [browser](samples/dashboard/platform/entry-client.ts).
The [dashboard layout](samples/dashboard/src/layouts/dashboard.go.vue)
owns the outer container, portfolio, refresh status and dialog state.
The Go compiler generates `RenderApp`, including the conditional comments
Vue needs for hydration.

[DashboardDialog.vue](samples/dashboard/src/components/DashboardDialog.vue) runs
inside `ClientOnly` and hosts separate search, asset details and trade components.
[Vue Router](packages/platform-vue/src/index.ts) switches between four file-based pages.
The [portfolio loader](samples/dashboard/src/loaders/portfolio.go.ts) fills
the Colada cache before SSR or standalone mounting. The browser reuses the
snapshot on hydration and sends one request to Go per page or range change.
[Navigation](samples/dashboard/src/composables/useNavigation.client.ts) synchronizes
Pinia with the committed route, including Back and Forward.
The router cancels superseded loads.
[Portfolio loading](samples/dashboard/src/composables/usePortfolio.client.ts) applies [local edits](samples/dashboard/src/core/portfolio.client.ts)
to each fresh snapshot. Both server builds omit these browser dependencies.
Browser tests check that hydration preserves the root children, including
comment nodes, and that refresh states and dialogs work after hydration.

The [HTTP handler](samples/dashboard/platform/http.go) validates the dashboard
view and passes [render.Page](samples/dashboard/platform/render/render.go) to
the [Go platform](packages/platform-vue/go). It supplies the request context and places
HTML, setup data and Teleport output in the Vite shell.
Root layout changes only require editing the Vue template and regenerating Go.

#### Which Vue gaps matter for this pilot?

Vue 3.5.48 added 155 tracked cases compared with 3.5.26. All 177 previously
mapped examples still pass. Of the added cases, 60 have passing equivalents,
62 remain unsupported and 33 fall outside the shared subset.
The table groups all 122 unsupported cases by the work needed.
The [matrix](tests/vue-ssr.md) lists each case and its reason.
A route only needs the rows it exercises.

| Remaining behavior | Cases | Decision and implementation work |
| --- | ---: | --- |
| Parallel component setup and error propagation | 8 | The native boundary handles rejected setup under nested Suspense. Invoking both parent and app error handlers while retaining the failed child template remains open. |
| Server prefetch hooks and reactive mutation | 12 | Prefer typed loaders and immutable snapshots. Porting these hooks would require invalidation and a model for writes during render. |
| Recursive scopes, VNodes, async wrapper slots and Teleports | 12 | Only needed for those rendering APIs. They need a VNode renderer, lazy component resolution or streaming target buffers. Imported SFCs and buffered Teleports cover this dashboard. |
| Custom directives | 19 | Add paired Go directive hooks for a concrete use case. |
| Compiler options, authored comments and whitespace | 9 | Keep the current Vite production settings. Other settings need matching compiler inputs and hydration fixtures on both sides. |
| Dynamic TransitionGroup tags and scope | 3 | Use fixed tags. Dynamic tags require validation and scope propagation. |
| Sets, nullable scalar models and array-valued `true-value` | 25 | Use array models with scalar choices. Shared data currently excludes Set and nullable scalars. |
| Listeners, element bindings, other forms, slots, display, lists and custom elements | 34 | Audit actual templates. Add typed key checks, object equality, serializers, iteration rules or case-preserving attributes as required. Use explicit fields, scalar choices and arrays for now. |

The pilot now exercises both reads and writes. The [watchlist tests](samples/dashboard/platform/dashboard.test.mjs)
cover pending saves, failure recovery and edits that overlap navigation.
[Private watchlists](docs/samples/dashboard.md#private-watchlists-on-the-local-dashboard)
are a loopback demo. Hiding balances changes the view. The underlying data
remains available to the browser.

For a production pilot, verify access checks on document, navigation and API
requests. Compare empty, populated and failed responses against Vue, verify
hydration and cancellation, and keep a rollback path. Expand the Vuetify
subset when a route needs another component and test it against the actual
Vue implementation.

### Maintaining the matrix

1. For a newly supported behavior, add a named template in
   [ssr-parity.test.ts](packages/compiler-vue/tests/ssr-parity.test.ts). In the
   corresponding [matrix row](tests/vue-ssr.md), set the status to `Passing`
   and put the template name in backticks in the last column. Other statuses
   require a reason. Keep the totals above in sync.
2. Run `npm run test:parity`. The check rejects missing rows, duplicate mappings,
   unknown template names, unreviewed cases and version mismatches.
3. To verify the original specs, use a checkout or extracted archive of
   [Vue core v3.5.48](https://github.com/vuejs/core/tree/v3.5.48) and run
   `npm run check:upstream -- /path/to/core`. The [indexer](packages/compiler-vue/src/upstream.ts)
   reads the TypeScript source without executing it. It checks case names,
   locations, modes and a digest of every spec, including its assertions.
4. When upgrading, pin matching Vue dependencies and run
   `npm run check:upstream -- /path/to/new-core --update`. Review removed
   rows in the diff. New cases and every case in a changed spec receive
   `Review`. Reclassify them, verify the upstream checkout again and run
   `npm test`. Keep the edited matrix in version control.

## Existing execution model

The [navigation loaders](#5-navigation-loaders) use the following execution
and cancellation rules for shared code.

### Iteration 9 design

Shared `*.go.ts` loaders support sequential and parallel execution. Go buffers rendering and waits for scheduled sibling setup before publishing each output region. The
[library comparison](tests/routine-comparison.md) covers Effect, Async.js,
Go errgroup and singleflight. Use errgroup in Go and a small JS implementation
that waits for every started callback, including on failure.

#### Implemented context and sequential execution

- Hide the context in shared source. Inject a parameter into async functions
  and pass the active scope at each call site on both targets. Go receives
  `context.Context` and JS receives a per-invocation context backed by an
  abort signal. Never store active context in module state. Test overlapping calls to the
  same loader across an `await`, cancelling only one.
- Keep the root explicit at the platform boundary. Go starts with `r.Context()`.
  The browser API creates a root with `Routine.createContext()` or
  `Routine.createContext({ signal })`, then calls `await Routine.run(root, loader, params)`.
  Only the owner can cancel the root. The `Routine.CTX()` compiler
  macro exposes a read-only view of the current scope for exceptional cases.
  Reject use outside a routine, escaping contexts and untransformed loader calls.
- Immediately await loader calls. The compiler also supplies the await for a
  direct call inside `Routine.result` and for its concise callback syntax.
  Reject stored promises, raw Promise helpers and raw timers. Sequential awaits
  compile to Go calls and error checks.

#### Implemented parallel execution

- Inject the child context into parallel callbacks. Reject captured parent
  contexts and shared writes. Allow nested groups and named result destructuring.
- Within a shared loader, only `Routine.parallel` starts concurrent tasks. It accepts named callbacks
  and returns results by declared key. [Promise.all](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/all)
  rejects on the first failure without cancelling siblings. Our group cancels
  siblings on the first unhandled failure, waits for all started tasks to exit
  and reports a single ParallelError unless the parent was cancelled or its
  deadline expired. Cancellation requires cooperative operations.
- Use [errgroup.WithContext](https://pkg.go.dev/golang.org/x/sync/errgroup#WithContext)
  in the Go runtime. Check the original parent context before publishing successful results.
  The group context is cancelled even on successful completion. Use a derived
  AbortController and wait for all started tasks in JS. Assemble the result
  in declaration order even when callbacks finish in reverse order.

#### Implemented deadlines and delays

- Use `Routine.sleep` for cancellable delays and `Routine.withTimeout` for a
  scoped child deadline. Inject the child context into the timeout callback.
  Always release the timer on exit. Accept whole milliseconds from 0 through
  2,147,483,647. Zero skips the delay or expires the deadline before entry.
- Wait for cleanup after expiration. Reject late success even if the callback
  catches cancellation. Test recovery outside the child scope, cancellation
  of a blocked query and nested deadlines around parallel groups.

#### Implemented errors and cleanup

- Recover from an awaited error with a typed fallback, try another operation
  or rethrow the original error. Inspect caught errors using `Routine.isCancelled`
  and `Routine.isTimeout`. In parallel groups, catch optional failures
  inside each task. There is no `Routine.allSettled` API planned.
- Use [Routine.result](docs/data/loaders.md#recoverable-results) for optional operations.
  Keep errors opaque and require an outcome check before reading either branch.
  Enclosing cancellation bypasses recovery. A live parent can recover from a
  child's timeout. Use `Routine.isParallelError` to recognize a group failure.
- Run synchronous `finally` exactly once on each exit, before subsequent code.
  Scope Go cleanup to the protected block. Initially reject `return`, explicit
  `throw` and `await` inside `finally`. Test cleanup order on both targets.

#### Shared data rules

- Keep object type aliases, inline Vue props and arrays. The native compiler
  enforces immutability throughout nested records and arrays. TypeScript
  `readonly` annotations are optional. No `Struct<T>` or `Readonly<T>` wrapper
  is required. Preserve optional fields, nullable records, array defaults
  and the generated Go and JSON representations.
- Reject class declarations, class expressions and constructor calls in
  `*.go.ts` and `*.go.vue`. Keep ordinary browser code unrestricted.
- Keep browser-owned editing state separate. Copy any nested values before
  editing them, including the dashboard assets updated during reload.
- Store timestamps as Unix milliseconds and use the paired `formatUTC` helper.
  Date-only fields can use calendar strings. Keep class instances, methods,
  function values and contexts out of data records. Use named functions and
  explicit routine callbacks for behavior. Allow standard library operations
  in shared code only with a known receiver, signature and tested Go equivalent.
  Enforce the allowlist in the compiler. Keep TypeScript's standard library
  declarations intact.
- TypeScript permits [mutable aliases of readonly properties](https://www.typescriptlang.org/docs/handbook/2/objects.html#readonly-properties).
  The [alias test](samples/playground/platform/boundaries.test.mjs) verifies that
  strict TypeScript accepts a nested record passed to a mutating helper.
  Go generation and both Vite builds reject the write in the helper.

#### Implemented concurrency checks and diagnostics

- The [safety tests](packages/compiler-vue/tests/safety.test.ts) cover writes through
  captures, aliases, nested fields, shallow copies, array methods and indirect
  calls. The generated Go race test shares one input across concurrent loaders
  and verifies that the original records and slice backing storage stay intact.
- [Compiler diagnostics](packages/compiler-vue/tests/diagnostics.test.ts) include
  source coordinates, carets and fixes for unsafe operations. The generators
  color terminal output and honor `NO_COLOR` and redirection.

#### Implemented dashboard integration

- Overview runs a required summary (2 s) and an optional chart (500 ms)
  concurrently. Other pages request only the summary. A chart error or
  timeout preserves the summary and selected range. A summary request
  failure cancels any pending chart request.
- [Go handler tests](samples/dashboard/platform/parallel_test.go) use simulated
  time to check reversed completion order, both deadlines, sibling cancellation
  and suppression of the response when the parent request is cancelled.
- [Chromium tests](samples/dashboard/platform/dashboard.test.mjs) compare partial
  HTML with Vue, verify hydration without a refetch and exercise chart-only
  retry. They also check that a timeout, failed sibling or superseding range
  change closes the upstream chart request.

## Backlog

The [planned follow-ups](#planned-for-later) are separate from this backlog.
Native Go streaming, advanced transitions, custom directives, additional
developer tools and public testing utilities remain unprioritized. Arbitrary JavaScript execution in production and general-purpose
TypeScript compilation are outside the project goal.

- **Server prefetch hooks (revisit later).** Keep `serverPrefetch` and
  `onServerPrefetch` in the unsupported inventory. Revisit when typed loaders
  and top-level `await` cannot express a real component requirement. Define
  ordering, error propagation and cancellation first. Keep external mutations
  prohibited throughout rendering and prefetch.
- **Cancellation and cleanup.** Review cancellation
  recovery at scope boundaries, asynchronous cleanup and restrictions on
  control flow inside `finally` using real loaders.
- **Race and first success (probably unnecessary).** Scoped deadlines cover
  timeout races. Leave replica selection to the future service client unless
  a presentation use case requires it.
- **Private mutable collections.** Local `let` rebinding is supported.
  Revisit in-place collection updates only when the compiler can prove
  exclusive ownership. Test aliases, captures and calls that could leak references.
- **Host service client integration (later).** Document how a project supplies
  upstream connection limits, overload handling and retries in the Go host.
- **Upstream request deduplication (later).** Evaluate Go `singleflight` in a
  host service client separately from per-request Colada deduplication.
  Define request scope, ownership of shared results and cancellation rules
  for independent waiters. Test that cancelling one waiter leaves the
  others able to finish. See the [comparison](tests/routine-comparison.md).
- **Standard JavaScript operations.** Extend the native allowlist with deterministic
  methods as Go implementations pass Vue comparisons. Keep JavaScript binary64
  semantics for arithmetic, including constant expressions. Require explicit
  inputs for clock, randomness and locale-dependent behavior.
- **Locale and time zone formatting (later).** Extend the UTC helpers with
  explicit locale and time zone inputs. Compare Go and JS output across daylight
  saving transitions and different host settings before enabling a format.

## Acceptance checks

For each new construct, add a positive example and a failing example for the closest
unsupported case. Compare against pinned Vue output before changing any expected HTML.
Include browser hydration for changes that affect DOM structure or interactions.

- `npm run test:local` runs formatting and lint checks, `npm test`, the installed
  consumer suite, Go vet and race checks.
- `npm test` runs the compiler, playground, Go, development server, dashboard
  and distribution notice checks.
- `npm run test:consumer` checks a packaged app against a Go host, including
  cold and warm query setup, browser-only loaders and title templates.
- `npm run test:go:race` checks generated loader fixtures and the tagged Go suite.
- `npm run bench:playground` measures rendering time and Go allocations.
- `npm run bench:loaders` compares generated Go loaders and measures the
  cost of scheduling two tasks under separate deadlines.
- `npm run bench:playground:rps` measures HTTP throughput and latency with Go capped at four
  concurrent execution slots. Compare repeated runs on the same host.
- When upgrading Vue, review the upstream test changes and rerun the matrix.
  The compiler relies on Vue's generated SSR helper calls.
