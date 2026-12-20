# Native Vue SSR roadmap

**Current stage · Iteration 4** — The playground compiles Vue templates, typed
setup code and simple presentation functions into Go. A Go HTTP server renders the
initial page. Standard Vue hydrates it in the browser. The current target is a
small, testable subset of Vue 3.5.26.

**Next proposed milestone** — Make ordinary reusable components work with slots,
attribute inheritance and common class and style bindings. These features affect
both HTML and hydration markers, and they appear throughout Vue's own tests.

## Direction

- Keep HTTP, request context, data access and business services in Go. Production
  SSR must run without a JavaScript engine. Node remains useful for builds and tests.
- Keep shared TypeScript focused on presentation. Compile accepted code to native
  Go and give developers a source location when a construct is unsupported.
- Keep standard Vue in the browser. One initial data payload should produce the
  same DOM on both sides without repeating the initial data request.
- Preserve sequential execution within a request. Introduce concurrency only
  through explicit, cancellable framework operations.

## Where we are

| Iteration | Delivered | Evidence |
| --- | --- | --- |
| 1 · Reference | Vite browser and SSR builds, recorded HTML and browser interaction tests | [Vue playground](apps/playground/src), [fixtures](tests/fixtures), [expected HTML](tests/expected) |
| 2 · Native baseline | Go output buffer, escaping, optional values and an HTTP executable with embedded assets | [Go runtime](go/ssr), [server](playground.go) |
| 3 · Templates | Vue SSR transforms translated into Go, compiler rejection tests and HTTP benchmarks | [Template compiler](packages/compiler-vue/index.mjs), [RPS runner](tests/rps/bench.mjs) |
| 4 · Setup and parity | Go structs from interfaces, typed setup locals, pure helpers and a broader comparison against Vue | [Setup compiler](packages/compiler-vue/setup.mjs), [generated Go](apps/playground/native/templates_gen.go), [parity tests](packages/compiler-vue/ssr-parity.test.mjs) |

## Support today

Each row describes the tested or implemented subset. An entry in the right column
is outside the current contract. Some unsupported cases already produce errors.
Others still need explicit diagnostics.

| Area | Works today | Missing or limited |
| --- | --- | --- |
| Components | Registered static imports, nested components and explicit props | Slots, automatic attribute inheritance, dynamic components and recursive component trees |
| Templates | Static text, escaped scalar interpolation, nested and void elements, multiple roots, hydration markers | Array and object display, raw HTML, custom directives and full SVG or custom element semantics |
| Attributes | Named bindings, boolean flags, ARIA, empty and nullable string values, string classes, reserved key and ref omission | Class arrays and objects, style normalization, dynamic keys and object spreads |
| Branches and loops | Boolean conditions, chained branches, nested loops over record arrays, multi-node template fragments | Index and key aliases, destructuring, ranges, iterables and object iteration |
| UI and CSS | Browser events, hydrated interaction, plain CSS and basic form attributes | `v-model`, `v-show`, scoped CSS, CSS variables, transitions and Teleport |
| Props and setup | Type-only `defineProps`, inline records, named interfaces, `const`, initial `ref` values and pure `computed` expressions | Runtime prop declarations, defaults, general prop coercion, destructuring, watchers and mutation during SSR |
| Shared TypeScript | Typed functions, arrow functions, a return or early return, ternaries, arithmetic, templates and record filtering | General control flow, mutable collections, arbitrary npm code, transitive imports and unrestricted JS coercion |
| Data | Strings, booleans, numbers, records, arrays of records, optional nullable strings and UTF-16 string length | General unions, full missing/null/undefined semantics, date and locale policies. Use strings for large IDs |
| Requests | Standard Go HTTP handlers, a fresh render buffer and preloaded public JSON | Live unified data client, request-scoped services, explicit client/server module enforcement and automatic context propagation |
| Async | Synchronous rendering with independent HTTP requests | PromiseRoutine, timers, cancellation across shared helpers, async setup, server prefetch, Suspense and streaming |
| Tooling | Production builds, type checks, generated-source consistency checks, local preview and benchmarks | Automatic module discovery, full source mapping, HMR and a development server |

## How we compare with Vue

The review used the tagged Vue 3.5.26 [server renderer tests](https://github.com/vuejs/core/tree/v3.5.26/packages/server-renderer/__tests__)
and [SSR compiler tests](https://github.com/vuejs/core/tree/v3.5.26/packages/compiler-ssr/__tests__).
The local cases are independent examples organized by the same behavior. They
compare final HTML. Vue also tests internal code generation, lifecycle behavior
and rendering modes that this project does not implement.

| Vue test family | Local comparison | Still open |
| --- | --- | --- |
| [Interpolation](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrInterpolate.spec.ts) and [text](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrText.spec.ts) | 5 templates covering scalars, encoded text, authored comments, whitespace and multiple roots | Object and array formatting |
| [Elements](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrElement.spec.ts) | 4 templates covering void tags, textarea content, reserved props and static flags | Child overrides and directive combinations |
| [Attributes](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderAttrs.spec.ts) | 7 templates covering escaping, boolean flags, empty versus absent values, name mapping and class strings | Full class and style normalization, SVG and custom elements |
| [Conditionals](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVIf.spec.ts) | 4 templates covering placeholders, branch chains, fragments and nested lists | Branches with slots or inherited attributes |
| [Lists](https://github.com/vuejs/core/blob/v3.5.26/packages/compiler-ssr/__tests__/ssrVFor.spec.ts) and [list sources](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrRenderList.spec.ts) | 4 templates covering text, multiple elements, nested loops and conditional children | Additional aliases and source types |
| [Components](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/render.spec.ts) and [computed values](https://github.com/vuejs/core/blob/v3.5.26/packages/server-renderer/__tests__/ssrComputed.spec.ts) | [Playground hydration](tests/hydration.test.mjs) and [setup tests](packages/compiler-vue/setup.test.mjs) verify nested props and request-local pure values | Async lifecycle, reactive changes during SSR, error handling and alternate render modes |

Run `npm run test:parity` for **24 templates × 4 input states = 96 HTML comparisons**.
The [matrix](packages/compiler-vue/ssr-parity.test.mjs) compiles Go once, executes
it and compares every result with the installed Vue renderer. It exercises missing,
null, empty and populated data. These are sample counts, not a percentage of
Vue's suite. Browser hydration is checked separately on three playground fixtures.

## Proposed milestones

The sequence below is a proposal. Each milestone has a concrete completion check.

| Iteration | Goal | Completion check |
| --- | --- | --- |
| 5 · Component composition | Default and named slots, fallback content, root attribute inheritance, class and style merging | A card with optional header and actions matches Vue for empty and populated slots, and hydrates without replacing elements |
| 6 · Forms and styling | `v-show`, common `v-model` controls, scoped style IDs and additional list aliases | Text, checkbox and select controls preserve their initial values and remain interactive after hydration |
| 7 · Shared language and boundaries | Define optional and null behavior, deterministic formatting, client-only fallbacks, server-only imports and paired libraries | Type and boundary violations fail with file and line information. Client bundles exclude server code. Both targets pass the same value tests |
| 8 · Unified data client | One typed API with a Go server implementation and JS browser implementation, per-request context and serialized initial state | A real data-backed page loads once on SSR, reuses state on hydration and fetches fresh data on browser navigation |
| 9 · Structured async | Explicit PromiseRoutine operations and timer helpers with deadlines and cancellation | Parallel work preserves result order, propagates cancellation and passes race tests. Shared mutations and raw Promise helpers fail compilation |
| 10 · Developer workflow | Node SSR development mode, HMR and Go build diagnostics | A source edit refreshes the browser and the same page passes the production Go comparison in CI |

Streaming, Suspense, Teleport, advanced transitions and custom directives remain
unprioritized. Arbitrary JavaScript execution in production and general-purpose
TypeScript compilation are outside the project goal.

## Acceptance checks

For each new construct, add a positive example and a failing example for the closest
unsupported case. Compare against pinned Vue output before changing any expected HTML.
Include browser hydration for changes that affect DOM structure or interactions.

- `npm test` runs the compiler, Go, HTML and browser checks.
- `npm run bench` measures rendering time and Go allocations.
- `npm run bench:rps` measures HTTP throughput and latency with Go capped at four
  concurrent execution slots. Compare repeated runs on the same host.
- When upgrading Vue, review the upstream test changes and rerun the matrix.
  The compiler relies on Vue's generated SSR helper calls.
