# go-ssr roadmap

[Implementation plan](#implementation-plan) · [Deferred and excluded work](#deferred-and-excluded-work) · [Delivered milestones](#where-we-are) · [Support today](#support-today) · [Acceptance checks](#acceptance-checks)

## Frontend libraries

Vue is the first supported frontend library. Its [template compiler](docs/vue/README.md)
lets go-ssr translate rendering operations into native Go code at build time.
We plan to add support for other frontend libraries. The integration guides
and compatibility checks currently cover Vue.

## Recent milestones

**Iteration 10 · Shared developer workflow** — Both samples use
[native Go SSR with Vite HMR](docs/samples/running.md#development-servers).
Run `npm run dev:playground` or `npm run dev:dashboard`. The dashboard starts
an in-memory portfolio API if the default service is offline.

**Iteration 9** — The [Vuetify dashboard](docs/samples/dashboard.md)
uses a [shared loader](docs/data/queries.md#unified-data-client) to fetch the summary and
chart in parallel on Go and in the browser. Each query has its own deadline.
The [Pinia portfolio store](samples/dashboard/src/stores/portfolio.go.ts)
reuses complete and partial SSR snapshots and refreshes on navigation.
The [integration trial](#dashboard-integration-trial) now covers async setup,
dynamic components, slots, Suspense and Teleport. Run it before promoting a route.

## Direction

- Build the browser application and render Vue in native Go on top of the
  project's existing HTTP server. The host owns the backend. Production SSR
  must run without a JavaScript engine. Node remains useful for builds and tests.
- Keep shared TypeScript focused on presentation. Compile accepted code to native
  Go and give developers a source location when a construct is unsupported.
- Keep standard Vue in the browser. One initial data payload should produce the
  same DOM on both sides without repeating the initial data request.
- Preserve sequential semantics inside each routine. The framework may schedule
  independent work in cancellable scopes with deterministic output. Apply the
  [generated Go safety contract](docs/compiler/typescript.md#generated-go-safety-contract)
  to every accepted program. Reject constructs whose safety the compiler cannot establish.

## Implementation plan

The decisions below describe the target architecture. The [support table](#support-today)
describes the current release. The order groups work by dependencies. Each
milestone has a concrete check for completion. Track unresolved questions
[separately](#deferred-and-excluded-work).

| Milestone | What developers should be able to do |
| --- | --- |
| [1. Project and server integration](#1-project-and-server-integration) | Add SSR to an existing Go service and generate a typed application from one project configuration. |
| [2. Plugins and modules](#2-plugins-and-modules) | Install a third-party integration without editing the compiler. |
| [3. Queries and mutations](#3-queries-and-mutations) | Reuse data across SSR and hydration, then update it through explicit browser actions. |
| [4. Pages and rendering](#4-pages-and-rendering) | Compose layouts, load independent subtrees concurrently and recover from failures. |
| [5. Navigation loaders](#5-navigation-loaders) | Resolve dependent reads in Go with one data request per navigation. |
| [6. Browser delivery](#6-browser-delivery) | Load the current route's assets early and defer unused browser widgets. |

### 1. Project and server integration

- Simplify project creation, development, type checking, builds and preview.
  Make the integration path work for both a new project and an existing Go
  server. Preserve the [Vite development workflow](docs/samples/running.md#development-servers).
- Expose mountable SSR and navigation data handlers. The host chooses where
  to mount them, applies authentication and authorization on every request,
  and owns API endpoints, business logic and server middleware. Define narrow
  logging and tracing interfaces for project or community implementations.
- Write generated files to disk under `.go-ssr/`. Move native output from
  `dist-go/` to `.go-ssr/go/`. Update imports, build commands, watches,
  fixtures and consistency checks together. Explicitly build and test the
  generated packages because recursive Go package discovery skips dot directories.
- Keep separate public module APIs. `addTemplate()` emits source including
  `.ts` and `.go.ts`. Compile generated shared code through the normal Go
  pipeline. `addTypeTemplate()` emits `.d.ts` declarations and registers them
  with the project's TypeScript environment. Regenerate on input changes.
- Generate route, layout, middleware, plugin injection and configuration
  types from the combined application and module registrations. Include
  typed custom page metadata. Keep application imports explicit.

**Check** that a clean consumer project can type-check before its first build,
mount the generated renderer beside an existing API and regenerate without
stale output. Reject references to missing layouts and browser-only services
in shared code.

### 2. Plugins and modules

**Runtime plugins.** Discover plugins automatically. Support paired native
Go and TypeScript implementations and shared `.go.ts` plugins. Use predictable
filename ordering with numeric prefixes, async initialization, opt-in parallel
execution and explicit `dependsOn` dependencies. Wait for providers before
starting consumers. Infer typed access through `ctx` from `return { provide: { … } }`.
Scope services to the SSR request or browser application.

**Hydration.** Expose a low-level public API to collect explicitly selected
state during SSR and restore it before browser consumers run. An external
package must be able to implement the Pinia integration through that API.
Never automatically serialize injected services, module options or host
configuration. Make public runtime values an explicit choice. Support both
state available during setup and state finalized after rendering.

**Build modules.** Register modules explicitly in project configuration with
typed options and defaults. Leave package installation to the JS and Go
package managers. Order modules by required and enabled optional
dependencies. Fail on missing requirements, cycles and duplicate registrations.
Keep this ordering independent of runtime plugin scheduling. Let modules
register either plugin format, Vite plugins and configuration, CSS, templates,
pages, layouts and route middleware. Use the same discovery and type generation
pipeline for these resources as for application files. Fail on conflicting
resources such as two pages for `/login` and report both sources.

**Compiler integrations.** Keep library-specific imports, validation and
rendering rules out of core. Support two levels of integration.

1. Map a JS package entry point or subpath to a Go import path. Resolve the
   original export even when locally aliased. Map it deterministically to an
   exported Go identifier for functions, values and component renderers.
2. Allow optional `include` or `exclude` lists and explicit name overrides.
   Infer the public contract from TypeScript and check compatible Go signatures.
   Go-authored integrations supply a compiler-readable `.d.ts`. Use standard
   renderer contracts for props, attributes and slots. Diagnose collisions,
   missing implementations and excluded exports used during SSR.

Support is per export. An integration must cover the full SSR behavior of
each advertised export for the library versions it supports. The integration
maintainer owns version support and hydration parity. The current
[Vuetify subset](docs/vue/vuetify.md) demonstrates partial coverage only.

**Check** that a community module can reproduce the dashboard integration,
including browser installation, CSS, theme and native rendering, using only
public extension points. Remove Vuetify branches from the core compiler.
Verify aliased imports, application and module conflicts, concurrent request
isolation and hydration against the actual Vue library.

### 3. Queries and mutations

- Make Pinia Colada the standard required query and mutation integration for
  Vue applications. Keep Pinia for shared application state. Expand shared
  query support beyond today's restricted [adapter](docs/data/queries.md#shared-pinia-colada-queries).
  Keep reactive `useQuery()` and add awaitable `useSuspenseQuery()` for
  top-level setup with Suspense.
- Redesign typed transport around intent. `defineQuery` declares a read and
  may use POST with a JSON body. A GET method alone cannot establish that an
  endpoint is safe to run during rendering. `defineMutation` declares a write
  and integrates with Colada mutations. Permit execution only through explicit
  browser actions. Block execution during SSR, hydration initialization,
  navigation loaders and automatic prefetch.
- Keep credential forwarding manual in an application helper. Audit header
  handling separately from HTTP method support. Preserve the [Go client's](packages/runtime/go/data/client.go)
  fresh outbound requests and test that incoming cookies, authorization and
  `Sec-Fetch-*` headers are never copied implicitly.
- **Investigate CSRF separately** before shipping authenticated writes.
  Document host and transport responsibilities and test the selected policy.
  The protection mechanism remains open.
- Update the dashboard to exercise a real write against a sample Go handler.
  Revisit [disabled queries and copied snapshots](samples/dashboard/src/composables/usePortfolio.client.ts)
  so invalidating an active query updates the UI. Demonstrate pending, failure
  and recovery without losing unrelated local edits.

**Check** that SSR, middleware and components share one request-scoped query
cache. Concurrent reads of a key join pending work. Successful and failed
public query results survive hydration without a duplicate initial fetch,
even with `staleTime: 0`. Verify ordinary freshness rules on later refreshes
and zero mutation requests from prohibited execution paths.

### 4. Pages and rendering

- Support named layouts and pathless route groups. Extend `definePage` with
  arbitrary typed, serializable route metadata, page keys and KeepAlive.
  Test preserved layout state, deliberate remounts and Back/Forward navigation.
- Change a middleware `false` result from HTTP 403 to 404 on SSR. Support
  explicit HTTP errors for other outcomes, including 403. Keep routing
  consistent on browser navigation and direct requests.
- Use `useHead()` for document titles, metadata and links. Render the resolved
  head into the initial HTML, deduplicate entries and remove stale contributions
  on navigation. Keep this separate from route metadata.
- Provide automatic page-level Suspense. Schedule independent sibling setup
  concurrently without requiring a parent loader. Keep output order stable,
  isolate child buffers and wait for cancelled work to finish. Preserve
  per-instance setup data and Teleport ordering across completion orders.
- Keep failed queries local by default. Allow an explicit throw to propagate
  through a shared `createError()` contract. Make `<ErrorBoundary>` with
  fallback slots and retry the single public local recovery API for shared
  components. Use `Error.go.vue` for unhandled failures. Preserve HTTP status
  and expose only public error fields to the browser.

**Check** sibling completion in both orders, a handled failure beside a
successful sibling, an unhandled failure, nested fallbacks, cancellation and
retry. Discard failed subtree output and state. Hydrate the same fallback
without refetching or leaking another request's data.

### 5. Navigation loaders

Add optional, explicit `defineLoader()` declarations to route records. A
navigation loader coordinates Colada reads. Components still consume the same
keys through `useQuery()` or `useSuspenseQuery()`. Keep component-level reads
available when a route does not need aggregation.

1. On initial SSR, run matched loaders directly in Go. Share the request's
   Colada cache and deduplicate work across parent and child loaders.
2. On client navigation, start route code loading and data loading together.
   Select newly entered loaders and retained loaders whose recorded inputs
   changed. Reuse unaffected parent data. Skip the data request when none
   need to run.
3. Send the selection in **one data request** to the host-mounted Go handler.
   Match the route and validate the selection and inputs on the server.
   Only registered read-only loaders are callable. Enforce access checks
   independently of which parent records the browser reuses.
4. Execute independent loaders concurrently and dependent reads close to the
   backend. Return individual public Colada snapshots, including recoverable
   errors, and per-loader dependencies. Cancel superseded work and prevent
   late results from overwriting a newer navigation.
5. Merge the accepted results into Colada before page setup consumes them.
   Preserve individual query keys and avoid an immediate second fetch.
   Use ordinary Colada invalidation after mutations. Allow explicit
   `refreshLoader()` for one loader and `refreshRoute()` for active route
   loaders. A query invalidation alone must not rerun an entire loader.

**Track dependencies at runtime in Go.** Compile route reads into accessors
that record parameter and query keys, including absent keys, and reads of
route name or path. Track whole collections when a read cannot be narrowed.
Collect reads safely across parallel tasks. Return the dependency set on SSR
and subsequent navigation. Replace it after each successful run so conditional
branches can change dependencies. No mandatory `loaderDeps` declaration.

**Check** a product loader that reads `id` and `currency` but ignores `tab`.
Changing only the tab sends no loader request. Adding a previously absent
currency or changing the product reruns the affected loader. Changing a
parent and child together still sends one request. Test branch changes,
redirects, timeouts, rapid navigation and explicit refresh. Measure browser
round trips and latency on a chain of dependent reads as well as independent
queries.

### 6. Browser delivery

- Support project-wide route `importMode` values `async` (default) and
  `sync`. Generate an asset manifest so SSR can emit `modulepreload` links
  for the matched route and its required shared chunks, plus its stylesheets.
  The browser should discover these from the response without first executing
  the router.
- Support Vue's `defineAsyncComponent()` for shared and browser-only
  components. Resolve shared components to native Go renderers during SSR.
  For `ClientOnly`, allow the browser to request a chunk when the component
  first renders conditionally or when its placeholder enters the viewport.
  Keep the fallback until the widget is ready. This is a fresh browser mount.
- Keep normal hydration for SSR content. Exclude delayed hydration. In a
  browser reproduction, a Pinia update before hydration changed the text but
  left an obsolete CSS class. A component must never hydrate against divergent
  state without explicit reconciliation.

**Check** the initial document and browser network trace for each route.
Verify the current page's CSS is available at first paint, the closed
dashboard dialog downloads no dedicated chunk and opening it loads the
widget once. Test a visible fallback, keyboard interaction and chunk failure.
Compare total initial route bytes and hydration time in both import modes.

## Deferred and excluded work

| Status | Scope |
| --- | --- |
| Required later | Resource prefetch on visibility or interaction for standard `RouterLink` and custom links. Defer implementation and choice of default. Keep data prefetch an explicit application decision through Colada. |
| Deferred | Page caching, route rules, deployment choices, runtime configuration and environment variable management. Keep the public/private boundary above in force. |
| Deferred | Layers, explicit resource overrides, module compatibility checks, automatic module registration, dependency option overrides, custom compiler transformations and direct native Go source generation by modules. |
| Deferred | Lifecycle hooks and centralized plugin error reporting, including `app:error`. Revisit `useState`, a higher-level hydration helper and single-flight mutations only with a concrete need. |
| Open | Decide where to package `useHead()`. Revisit `useSeoMeta()` if the standard API proves insufficient. Assess additional developer tools and public testing utilities separately from the required regression tests. |
| Excluded | Component and composable auto-imports, automatic resource overrides, framework-managed backend endpoints, static site generation, server components, islands and delayed hydration. |

## Where we are

| Iteration | Delivered | Evidence |
| --- | --- | --- |
| 1 · Reference | Vite browser and SSR builds, recorded HTML and browser interaction tests | [Vue playground](samples/playground/src), [fixtures](tests/fixtures), [expected HTML](tests/expected) |
| 2 · Native baseline | Go output buffer, escaping, optional values and an HTTP executable with embedded assets | [Go runtime](packages/runtime/go/ssr), [server](samples/playground/platform/main.go) |
| 3 · Templates | Vue SSR transforms translated into Go, compiler rejection tests and HTTP benchmarks | [Template compiler](packages/compiler-vue/src/index.ts), [RPS runner](tests/rps/bench.mjs) |
| 4 · Setup and parity | Go structs from record types, typed setup locals, pure helpers and a broader comparison against Vue | [Setup compiler](packages/compiler-vue/src/setup.ts), [generated Go](samples/playground/dist-go), [parity tests](packages/compiler-vue/tests/ssr-parity.test.ts) |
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
| [Vue Router 5.7.6](docs/vue/routing.md#playground-routing) | Both samples use Vue Router to discover `src/pages/**/*.go.vue` for Vite and Go. Nested layouts, folder indexes, ranked static, required, optional, repeatable and catch-all segments, generated route types, `props: true`, `RouterView`, named links, active classes and browser history | Named views, lazy pages, custom path regexes, direct template access to route queries and custom link slots remain unsupported |
| [Navigation middleware](docs/vue/routing.md#navigation-middleware) | Async global, layout and page rules through `definePage`, Go and Vue Router `beforeEach`, optional `from`, repeat execution on hydration, `import.meta.env.SSR`, request-scoped Pinia reads and initialization, Routine cancellation, blocks, redirects and browser leave/update hooks | Inline middleware with route-specific types is deferred. Named and global rules use generic parameter maps. No dynamic registration, `next`, arbitrary shared store writes, `beforeResolve` or `afterEach` compilation |
| [Pinia stores](docs/vue/pinia.md) | Setup Stores in `src/stores/*.go.ts`, `ref`, chained `computed` getters, `storeToRefs`, pre-render `initialize`, actions wrapped in `$clientOnly` and SSR hydration | One store per file. One shared loader per initializer. No Option Stores, render-time writes or subscriptions |
| Props and setup | Type-only `defineProps`, inline records, named record types, `const`, typed empty refs, lazy `computed` and single-assignment immediate watchers | Runtime prop declarations, defaults, general prop coercion, destructuring, arbitrary watchers and general mutation during SSR |
| Shared TypeScript | Typed functions, arrow functions, a return or early return, ternaries, arithmetic, templates, record filtering, string array `includes`, object and array spread | General control flow, arbitrary iterables, argument spread, mutable collections, arbitrary npm code, transitive imports and unrestricted JS coercion |
| Data | Strings, booleans, binary64 numbers, records, optional scalars, objects and arrays, nullable objects, required arrays defaulted to `[]`, simple optional chaining, lazy coalescing, guarded reads, UTF-16 length, paired number and UTC formatting | Arbitrary unions, user-defined type guards and locale-aware formatting. Arrays are always non-nullable. Use strings for large IDs |
| Boundaries | Shared `*.go.vue` components, plain `*.vue` subtrees under [ClientOnly](docs/vue/client-only.md#client-only-components), opt-in `*.go.ts` for TypeScript, shared, client and server import checks and paired library functions | Arbitrary library adapters, automatic lazy loading and a general plugin registry |
| Requests | [Shared typed queries](docs/data/queries.md#unified-data-client), Go request context, JS abort signals, hydration reuse and browser refresh | GET only, fixed local API paths, required string parameters and named record responses. No typed mutation transport |
| [Pinia Colada](docs/data/queries.md#shared-pinia-colada-queries) | Optional adapter, request-scoped query reuse, successful snapshots hydrated before the first guard and browser refresh | Restricted shared query options and bindings. No failed-query hydration or aggregated navigation requests |
| Async | Sequential loaders in `*.go.ts`, implicit context, cancellation, `Routine.run`, `Routine.createContext`, `Routine.CTX().cancelled`, `Routine.parallel`, `Routine.sleep`, `Routine.withTimeout`, recovery, synchronous cleanup and typed top-level `await` under Suspense with [component error capture](docs/vue/async-setup.md#component-error-capture) | Loader-to-loader calls stay in one module. Parallel tasks require static names. Use zero-argument async arrows for tasks and timeouts, or `() => Routine.result(load())` for a recoverable task. No arbitrary throws, async cleanup, raw timers, server prefetch hooks, automatic sibling concurrency, arbitrary Vue error handlers or streaming |
| Tooling | Production builds, type checks, generated-source consistency checks, local preview, benchmarks and HMR in both samples | Automatic discovery beyond pages and middleware and full source mapping |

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
[WeeklyContext](samples/dashboard/src/components/WeeklyContext.go.vue) awaits a deadline-bound
loader for Holdings. [WeeklyNote](samples/dashboard/src/components/WeeklyNote.go.vue)
captures failures with `onErrorCaptured`. The browser checks include an initial
503 or deadline, fallback hydration without a refetch, recovery, removal
during a request, reuse of initial data and a fresh request after remount.

#### Shared dashboard root

[App.go.vue](samples/dashboard/src/App.go.vue) is the dashboard root for Go,
[Node SSR](samples/dashboard/platform/entry-server.ts) and the [browser](samples/dashboard/platform/entry-client.ts).
It owns the outer container, portfolio, refresh status and dialog state.
The Go compiler generates `RenderApp`, including the conditional comments
Vue needs for hydration.

[DashboardDialog.vue](samples/dashboard/src/components/DashboardDialog.vue) runs
inside `ClientOnly` and hosts separate search, asset details and trade components.
[Vue Router](packages/platform-vue/src/index.ts) switches between four file-based pages.
[Portfolio middleware](samples/dashboard/src/middleware/portfolio.global.go.ts) warms
the Colada cache before SSR or standalone mounting and reuses the snapshot on hydration.
[Navigation](samples/dashboard/src/composables/useNavigation.client.ts) synchronizes
Pinia with the committed route, including Back and Forward.
[Portfolio loading](samples/dashboard/src/composables/usePortfolio.client.ts) cancels
superseded requests and applies [local edits](samples/dashboard/src/core/portfolio.client.ts)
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
| Parallel component setup and error propagation | 8 | The native boundary handles rejected setup under nested Suspense. Automatic sibling scheduling and invoking both parent and app error handlers while retaining the failed child template remain open. |
| Server prefetch hooks and reactive mutation | 12 | Prefer typed loaders and immutable snapshots. Porting these hooks would require invalidation and a model for writes during render. |
| Recursive scopes, VNodes, async wrapper slots and Teleports | 12 | Only needed for those rendering APIs. They need a VNode renderer, lazy component resolution or streaming target buffers. Imported SFCs and buffered Teleports cover this dashboard. |
| Custom directives | 19 | Add paired Go directive hooks for a concrete use case. |
| Compiler options, authored comments and whitespace | 9 | Keep the current Vite production settings. Other settings need matching compiler inputs and hydration fixtures on both sides. |
| Dynamic TransitionGroup tags and scope | 3 | Use fixed tags. Dynamic tags require validation and scope propagation. |
| Sets, nullable scalar models and array-valued `true-value` | 25 | Use array models with scalar choices. Shared data currently excludes Set and nullable scalars. |
| Listeners, element bindings, other forms, slots, display, lists and custom elements | 34 | Audit actual templates. Add typed key checks, object equality, serializers, iteration rules or case-preserving attributes as required. Use explicit fields, scalar choices and arrays for now. |

**P1** covers the compiled template paths above. Before a pilot, compare a real
read-only route against Vue with empty, populated and failed responses, verify
hydration and cancellation, and keep a rollback path. Authentication and request
identity propagation are outside the sample's scope. Masking leaves public data
in the hydration payload and export.

**P2** includes the seeded sample database. Write endpoints, validation, conflict
handling, browser reconciliation and persistent edits remain separate work.
**P3** covers broader third-party components. Prioritize a specific component
when a route needs it and test it against its real Vue implementation.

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

The following notes describe the implemented loader primitives that the
[navigation plan](#5-navigation-loaders) builds on.

### Iteration 9 design

Shared `*.go.ts` loaders support sequential and parallel execution. Go buffers rendering and waits for async setup at each component. The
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

Native Go streaming, advanced transitions and custom directives remain
unprioritized. Arbitrary JavaScript execution in production and general-purpose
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
- **Task-local mutation.** Consider local accumulators and
  private mutable collections once the compiler can prove exclusive ownership.
  Test aliases, captured values and calls that could leak references.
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

- `npm test` runs the compiler, Go, HTML and browser checks.
- `npm run test:go:race` checks generated loader fixtures and the tagged Go suite.
- `npm run bench:playground` measures rendering time and Go allocations.
- `npm run bench:loaders` compares generated Go loaders and measures the
  cost of scheduling two tasks under separate deadlines.
- `npm run bench:playground:rps` measures HTTP throughput and latency with Go capped at four
  concurrent execution slots. Compare repeated runs on the same host.
- When upgrading Vue, review the upstream test changes and rerun the matrix.
  The compiler relies on Vue's generated SSR helper calls.
