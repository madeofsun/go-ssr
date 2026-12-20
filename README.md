# Vue SSR in native Go

The playground serves the same Vue client from two SSR implementations. Vue 3.5.26
provides the reference in Node. The [compiler](packages/compiler-vue)
generates [native Go types and functions](apps/playground/native/templates_gen.go)
from App.go.vue, ReadingCard.go.vue, BookRow.go.vue and reading.go.ts. The binary embeds the Vite browser assets and public
fixture data. It runs without a server-side JavaScript engine.

See the [roadmap](ROADMAP.md) for supported features and proposed milestones.
The [Vue SSR compatibility matrix](tests/vue-ssr.md) links each upstream case
to its local test or explains why it remains unsupported or excluded.

## Run

The repo selects Go 1.27.5 through `go.mod` and Node 26.15.1 through
`.nvmrc`. With nvm installed, run `nvm use` in the workspace root before
running npm scripts. Check the active versions with `go version` and
`node --version`. Use a POSIX shell and install dependencies from the lockfile once.

```sh
npx pnpm@10.18.3 install --frozen-lockfile
```

The browser tests use Playwright Chromium or locally installed Google Chrome.
If neither is available, run `npx playwright install chromium`.

```sh
npm test
./dist/playground
```

Open [the native reading list](http://127.0.0.1:4174/reading) and toggle **Unread only**.
Open **Display settings** to edit the heading, number the visible books, hide authors
or print the list. The print button becomes interactive after Vue mounts.
Try [the empty list](http://127.0.0.1:4174/empty) and [escaping cases](http://127.0.0.1:4174/escaping).
Run `npm run preview` in another terminal for the [Vue reference](http://127.0.0.1:4173).

The Go preview loads embedded public JSON at startup and renders fresh HTML for
each request. Run `npm run build:go` to regenerate the Go code, build the browser
bundle and compile the binary. Run `npm run build` for the Vite reference builds.
There is no watch server.

## Vuetify dashboard

The [portfolio dashboard](apps/dashboard/src/Dashboard.go.vue) has two entry
points. To try it as a static Vue app, build and serve the client first.

```sh
npm run build:dashboard:client
npm run preview:dashboard:client
```

Open [the Vite preview](http://127.0.0.1:4180/). The browser mounts Vue and
Vuetify into an empty container. To serve the same page with native SSR, run
the following in a second terminal.

```sh
npm run build:dashboard
npm run preview:dashboard
```

Compare [Go SSR](http://127.0.0.1:4181/) with the [client-only route](http://127.0.0.1:4181/client)
with JavaScript disabled. Try a [filtered chart and table](http://127.0.0.1:4181/?range=1M&filter=Crypto),
[holdings](http://127.0.0.1:4181/holdings), [transactions](http://127.0.0.1:4181/transactions)
or [watchlist](http://127.0.0.1:4181/watchlist). With JavaScript enabled, Vue
hydrates the page. Search, CSV export, watchlist edits and simulated trades
run in the browser. Edits reset on reload. Hiding balances only masks the UI.

The [build script](apps/dashboard/fixture.mjs) prepares public fictional data
and chart coordinates as JSON. The [Go executable](apps/dashboard/main.go)
embeds this data and the browser bundle. Each request selects a view, range,
filter and balance visibility, then renders the [compiled template](apps/dashboard/native/dashboard_gen.go)
and serializes the same state for hydration. [Root.vue](apps/dashboard/src/Root.vue)
handles browser actions and dialogs. Its [Go wrapper](apps/dashboard/native/render.go)
emits the container and closed dialog placeholder. No Node process is needed
to run the executable.

### Native Vuetify subset

Use explicit named imports from `vuetify/components` in an unscoped `.go.vue`
file. The [compiler](packages/compiler-vue/vuetify.mjs) selects the matching
[Go renderer](go/vuetify/render.go) for the default light, left-to-right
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

## Compiling setup and templates

1. [generate.mjs](apps/playground/generate.mjs) registers `*.go.vue` components and
   `*.go.ts` modules. The [setup pass](packages/compiler-vue/setup.mjs) reads type
   declarations, imports and pure functions. It generates Go structs with JSON tags
   and per-render locals. [render.go](apps/playground/native/render.go) allocates
   the output buffer and passes the request data to the generated root component.
2. At build time Vue compiles each template to its SSR render function. The
   [generator](packages/compiler-vue/index.mjs) parses that function as an AST,
   translates supported operations into Go and runs gofmt. Vue controls whitespace,
   escaping of static text, fragment markers and conditional comments. Keep Vue's
   compiler and runtime pinned together because the generator depends on the
   emitted helper calls.
3. Run `npm run generate` after Vue or shared TypeScript edits. Keep the generated Go file with
   the source. `npm run check:generated` fails if it is stale and leaves it untouched.
   Go-only tests can use the generated file without Vite or Node.

### Supported TypeScript

The following constraints apply to native code in `*.go.ts` and `*.go.vue`.
Regular TypeScript and Vue files use normal JavaScript APIs and Vite tooling.

- Use `<script setup lang="ts">` with `defineProps<T>()`. The type can be an
  inline record, a local interface or a named import. Declare types and helpers
  before use. The project registers each shared module explicitly.
- Use a standalone type-only `defineEmits<T>()` declaration with `$emit`
  in template event handlers. Browser handlers are omitted from native HTML.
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
  [visibleBooks](apps/playground/src/reading.go.ts). Filter predicates must be
  single-parameter expression arrows. Shared modules can export interfaces and
  pure functions. Transitive imports are unsupported.
- Native expressions support a small selection of standard JS operations, including
  string and array `.length` and record-array `.filter()`. Calls such as
  `.toUpperCase()`, `.toFixed()` and `Date.now()` fail native compilation.
  Use the paired helpers below for formatting.
- General mutation, async setup and arbitrary library calls fail compilation.
  An immediate watcher may initialize an empty ref as described below.
  Run `npm run typecheck` for Vue's full type checks and `npm run test:compiler`
  for [executable setup tests and rejection cases](packages/compiler-vue/setup.test.mjs).

### Lazy computed values and immediate watchers

Go creates a [memoized getter](go/ssr/values.go) for each `computed`. The first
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
known fields from multiple inputs. Use an explicit interface annotation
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
  an interface with explicit fields before rendering.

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
input and hydration boundaries. The [generated structs](apps/playground/native/templates_gen.go)
use ordinary typed fields and JSON tags. Use [`ssr.UnmarshalFresh`](go/ssr/record.go)
when decoding a new payload into a record, especially when reusing a destination.

```go
var book native.Book
if err := ssr.UnmarshalFresh(data, &book); err != nil {
    return err
}
```

Decoding starts from zero and replaces the destination only on success.
Scalar-only records use Go's standard decoder. Calling `json.Unmarshal`
directly on a reused scalar record can retain fields from the previous payload.
Containers keep specialized handling for arrays and required objects.
All declared hydration fields are public. The
[Node preview](apps/playground/src/entry-server.ts) selects and normalizes the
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
function ratingLabel(book: Book): string {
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

Import named helpers from `@vue-go/runtime/format` in setup or a registered
shared module. These [JavaScript functions](packages/runtime/format.mjs) have
[native Go implementations](go/ssr/format.go) and [cross-runtime tests](packages/compiler-vue/format.test.mjs).

| Call | Contract |
| --- | --- |
| `formatNumber(n)` | JavaScript number spelling, including exponent thresholds and zero for negative zero |
| `formatFixed(n, digits)` | JavaScript `toFixed` rounding for 0–6 integral decimal places. Invalid precision yields an empty string |
| `formatUTC(epochMillis)` | ISO UTC timestamp with milliseconds, for integral Unix milliseconds in years 0001–9999. Invalid input yields an empty string |

Supply time and random data through the public state. Native expressions cannot call
the system clock, random generators or locale-dependent formatters. See the
rating in [BookRow.go.vue](apps/playground/src/BookRow.go.vue) for a live example.

### Module boundaries

| Module | Examples | Allowed project imports |
| --- | --- | --- |
| Native shared | `App.go.vue`, `reading.go.ts` | Other registered native sources, supported Vue APIs, paired runtime helpers and the [Vuetify subset](#native-vuetify-subset) |
| Ordinary shared JS | `app.ts`, `Layout.vue` | Shared modules including native sources and ordinary JS libraries |
| Client only | `entry-client.ts`, `*.client.vue`, `*.client.ts`, `client/` | Shared and client modules, browser dependencies |
| Server only | `entry-server.ts`, `*.server.ts`, `server/` | Shared and server modules, Node dependencies for the reference build |

Use `import type { Book } from './reading.go'` for `reading.go.ts` and
`import BookRow from './BookRow.go.vue'` for the component. The suffix opts in to
the native language. Register each native source in [generate.mjs](apps/playground/generate.mjs).
The Go compiler rejects ordinary files as inputs. Use plain files for JavaScript
glue such as [app.ts](apps/playground/src/app.ts). Keep production services in Go.

Both the native compiler and the
[Vite plugin](packages/compiler-vue/boundaries.mjs) check imports. Re-exports,
side effects, type-only imports and literal dynamic imports follow the same
rules. Move common types into a shared file. Native sources require literal
module paths and reject `import.meta.glob`. For ordinary files, dynamically
constructed imports can only be checked when Vite resolves them. These checks cover project source and
build outputs. They are not a sandbox for third-party packages.

### Client-only components

In a `*.go.vue` file, import the wrapper and the browser component locally.
Pass props and event listeners directly to the component. Use the optional
`#fallback` slot for content that can render on both servers.

```vue
<script setup lang="ts">
import ClientOnly from '@vue-go/runtime/ClientOnly.vue'
import PrintList from './PrintList.client.vue'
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

The [compiler pass](packages/compiler-vue/client-only.mjs) accepts a relative
default import of a `*.client.vue` component used inside the default slot.
It rejects use in shared setup, in the fallback and outside the wrapper.
Keep browser-only libraries inside the client component. The Go and Vite SSR
builds remove the client import and default slot before resolving the widget.
Vue hydrates the fallback first, then renders the default slot after mount.
Without a fallback the servers emit an empty fragment. A static import still
loads eagerly in the browser.

Use the [Vite configuration](apps/playground/vite.config.ts) to pass
`boundaries.api.componentIdGenerator` to Vue. This keeps scoped CSS IDs based
on the original file across all three builds.

### Supported templates

The subset includes static HTML, escaped interpolation, simple named attributes,
boolean bindings, conditional branches, loops over arrays and literal objects,
and registered child components with explicit props. Expressions support typed
field access, length, boolean logic, strict comparisons and optional string
fallbacks. Vue handles browser events. Arbitrary methods, dynamic attribute names,
and raw HTML fail generation.

### Forms, loops and styling

- Bind native inputs, textareas and selects to a simple field path with
  `v-model`. Use a writable ref for interactive state. The [Go runtime](go/ssr/forms.go)
  renders initial values, checked flags and selected options. Vue handles edits
  and the `.trim`, `.number` and `.lazy` modifiers after hydration. Component
  models, file inputs and object-valued choices are outside this subset.
- Use a boolean for one checkbox or a scalar array for a checkbox group or
  multiple select. Explicitly type an empty selection such as `ref<string[]>([])`.
  Radio buttons and options compare scalar values using Vue's string conversion,
  so a numeric model can select an option with a matching string value.
- Arrays support `v-for="(book, i) in books"` and shallow field aliases such as
  `v-for="({ title: name }, i) in books"`. Indices start at zero. The three
  aliases in `v-for="(value, key, i) in { first: a, second: b }"` require a
  literal object with unique identifier keys and one scalar value type.
  Go maps and decoded records do not guarantee the original JS key order.
- `v-show` accepts a condition and merges `display:none` into the existing style
  when hidden. The browser keeps the element in the DOM.
- Use `<style scoped>` and `:slotted(...)` as in [ReadingCard.go.vue](apps/playground/src/ReadingCard.go.vue).
  Vite builds the stylesheet. The native compiler uses the same production
  hash of the project-relative filename and full SFC source. Register paths
  relative to the Vite root and regenerate Go after CSS edits. Custom scope ID
  generators and CSS `v-bind()` are unsupported.

### Composing components

- [ReadingCard.go.vue](apps/playground/src/ReadingCard.go.vue) renders the default slot
  and two named slots. [App.go.vue](apps/playground/src/App.go.vue) supplies the list,
  heading and filter button. Slot expressions use the parent's bindings. Use
  `<template #actions v-if="enabled">` to conditionally provide a slot or
  `v-if="$slots.actions"` to check its presence. Names must be static. Scoped
  slot props are unsupported.
- The [slot runtime](go/ssr/slots.go) preserves Vue's fragment comments. Missing
  slots and comment-only branches select fallback content. A standalone
  interpolation that produces an empty string still supplies content.
- Undeclared attributes fall through to a single root element or component.
  Multiple roots receive no automatic attributes. Use
  `defineOptions({ inheritAttrs: false })` with `v-bind="$attrs"` to choose
  a different target. Typed records also support [object binding](#object-array-and-prop-spread).
- The [attribute runtime](go/ssr/attrs.go) keeps source order. Later attributes
  override earlier ones, classes combine and later style properties win on
  matching keys. Templates accept class strings, boolean maps and nested arrays,
  plus style strings, arrays and literal objects with string or numeric values.
  Use unique keys within each class or style object. The compiler rejects
  duplicate keys and the special object literal key `__proto__`.
  CSS custom properties keep their case. These forms apply to template bindings.
  General object and array expressions in shared TypeScript remain limited.

## What must match

- [App.go.vue](apps/playground/src/App.go.vue) uses typed props, a computed list,
  a nested component, conditional content and a client-side filter. The Go version
  renders the initial unfiltered state. Vue takes over interactivity in the browser.
- [Compiler tests](packages/compiler-vue/compiler.test.mjs) build and run a separate
  template against Vue SSR and check that unsupported templates fail compilation.
  Run them with `npm run test:compiler`.
- [SSR parity tests](packages/compiler-vue/ssr-parity.test.mjs) compare generated
  Go HTML with Vue 3.5.26 for 205 templates across four input states.
  Run `npm run test:parity` for the comparisons and offline mapping checks.
  See [Maintaining the matrix](ROADMAP.md#maintaining-the-matrix) to verify
  the inventory against a Vue checkout or update it for a new release.
- [Inputs](tests/fixtures) are JSON. [Expected HTML](tests/expected) is the exact
  UTF-8 output of Vue's renderToString, without the page shell or trailing newline.
  Preserve the fragment and conditional comments. Review any changes to these files
  against the pinned Vue renderer before accepting them.
- [Go tests](apps/playground/native/render_test.go) and [Vue tests](tests/reference.test.mjs)
  compare output with those files. Run `npm run test:go` independently of Vite.
  The npm scripts include a local linker workaround for Go 1.21 on Apple Silicon.
- [Browser tests](tests/hydration.test.mjs) compare both HTTP responses to live Vue
  output. They check that only the client-only fallback is replaced after hydration,
  then exercise the filter, form controls, print action and scoped styles. They also check that script-like text remains
  data. The fixtures cover missing, null and empty authors, an empty list, escaped
  attributes, Unicode and large string IDs.

## Benchmarks

### HTTP requests per second

Run `npm run bench:dashboard` for the [dashboard benchmark](tests/rps/dashboard.mjs).
Allow about 100 seconds after the builds. It compares a single production
Node process running Vue and Vuetify SSR with the native dashboard binary
using `GOMAXPROCS=4`. Both render the overview at `/` with eight holdings
and a six-month chart. Each request includes fresh SSR, serialization of the
hydration payload, page assembly and HTTP transfer. Fixture data and chart
coordinates are already in memory. HTML is never cached.

The [shared runner](tests/rps/http.mjs) verifies identical full response
bodies before timing. The dashboard uses 1, 4, 16 and 64 connections and
the same loopback client, warmup, alternating order and median reporting
as the playground below. Neither benchmark loads browser assets or includes
TLS, compression, external data access or browser hydration.

Run `npm run bench:rps` from the workspace root. Allow about 2½ minutes after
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

Run `sh scripts/go.sh test -run '^$' -bench BenchmarkPublicStateJSON ./apps/playground/native`
to measure decoding and encoding the three-book fixture separately from rendering.

Run `npm run bench` to compare [Go](apps/playground/native/render_test.go) and
[production Vue SSR](tests/bench.mjs) on 0, 3 and 1,000 books. Both start with
decoded inputs and produce the application HTML string. The 1,000-row input cycles
through the reading fixture with unique IDs. Vue creates an app per render. Go
calls a specialized function with a local buffer. Go also reports allocations.

These measurements exclude data loading, HTTP, page assembly, JSON serialization
and browser hydration. They measure the generated playground renderer. Use
repeated runs on the same machine when evaluating changes.

## Compiler direction

The [Go runtime](go/ssr) supports the operations used by these fixtures, including
escaping, static attribute names and Vue hydration markers. StringLen counts UTF-16
code units for valid UTF-8. The [value runtime](go/ssr/values.go) represents
optional fields with Go pointers. See [field semantics](#missing-fields-and-null).

Shared TypeScript stays limited to simple presentation logic. Browser behavior and Go services stay
in separate modules. Use one typed client contract with a Go implementation during
SSR and a JS implementation for browser requests. Serialize the initial result once
so hydration doesn't repeat the request.

Keep rendering synchronous. Plan explicit PromiseRoutine operations for asynchronous
work and timers outside rendering, with Go request context propagation. Shared code
should avoid raw Promise helpers and timers. Cancellation and error semantics are
still open.
