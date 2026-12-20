# Vue SSR in native Go

The playground serves the same Vue client from two SSR implementations. Vue 3.5.26
provides the reference in Node. The [compiler](packages/compiler-vue)
generates [native Go types and functions](apps/playground/native/templates_gen.go)
from App.vue, ReadingCard.vue, BookRow.vue and reading.ts. The binary embeds the Vite browser assets and public
fixture data. It runs without a server-side JavaScript engine.

See the [roadmap](ROADMAP.md) for supported features and proposed milestones.
The [Vue SSR compatibility matrix](tests/vue-ssr.md) links each upstream case
to its local test or explains why it remains unsupported or excluded.

## Run

Use Go 1.21+, Node 22.13+ with npm, and a POSIX shell. Install the workspace
dependencies from the lockfile once.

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
Open **Display settings** to edit the heading, number the visible books or hide authors.
Try [the empty list](http://127.0.0.1:4174/empty) and [escaping cases](http://127.0.0.1:4174/escaping).
Run `npm run preview` in another terminal for the [Vue reference](http://127.0.0.1:4173).

The Go preview loads embedded public JSON at startup and renders fresh HTML for
each request. Run `npm run build:go` to regenerate the Go code, build the browser
bundle and compile the binary. Run `npm run build` for the Vite reference builds.
There is no watch server.

## Compiling setup and templates

1. [generate.mjs](apps/playground/generate.mjs) registers Vue components and shared
   TypeScript files. The [setup pass](packages/compiler-vue/setup.mjs) reads type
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

- Use `<script setup lang="ts">` with `defineProps<T>()`. The type can be an
  inline record, a local interface or a named import. Declare types and helpers
  before use. The project registers each shared module explicitly.
- Supported values include strings, booleans, numbers, records, arrays of records or scalars
  and optional nullable strings. The compiler maps TypeScript numbers to Go
  `float64`. Keep large IDs as strings.
- Use `const`, `ref(initialValue)` and `computed(() => expression)`. Read refs with
  `.value` in setup. Template bindings unwrap automatically. Go evaluates pure
  computed expressions eagerly once per render. Vue owns subsequent client changes.
- Local and shared functions take typed parameters. Use an expression body, a
  single return or one early return followed by a final return. Examples include
  string formatting, arithmetic, ternaries and the record filter in
  [visibleBooks](apps/playground/src/reading.ts). Filter predicates must be
  single-parameter expression arrows. Shared modules can export interfaces and
  pure functions. Transitive imports are unsupported.
- Mutations, watchers, async setup and arbitrary library calls fail compilation.
  Run `npm run typecheck` for Vue's full type checks and `npm run test:compiler`
  for [executable setup tests and rejection cases](packages/compiler-vue/setup.test.mjs).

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
- `v-show` accepts a boolean and merges `display:none` into the existing style
  when hidden. The browser keeps the element in the DOM.
- Use `<style scoped>` and `:slotted(...)` as in [ReadingCard.vue](apps/playground/src/ReadingCard.vue).
  Vite builds the stylesheet. The native compiler uses the same production
  hash of the project-relative filename and full SFC source. Register paths
  relative to the Vite root and regenerate Go after CSS edits. Custom scope ID
  generators and CSS `v-bind()` are unsupported.

### Composing components

- [ReadingCard.vue](apps/playground/src/ReadingCard.vue) renders the default slot
  and two named slots. [App.vue](apps/playground/src/App.vue) supplies the list,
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
  a different target. General object spreads are unsupported.
- The [attribute runtime](go/ssr/attrs.go) keeps source order. Later attributes
  override earlier ones, classes combine and later style properties win on
  matching keys. Templates accept class strings, boolean maps and nested arrays,
  plus style strings, arrays and literal objects with string or numeric values.
  CSS custom properties keep their case. These forms apply to template bindings.
  General object and array expressions in shared TypeScript remain limited.

## What must match

- [App.vue](apps/playground/src/App.vue) uses typed props, a computed list,
  a nested component, conditional content and a client-side filter. The Go version
  renders the initial unfiltered state. Vue takes over interactivity in the browser.
- [Compiler tests](packages/compiler-vue/compiler.test.mjs) build and run a separate
  template against Vue SSR and check that unsupported templates fail compilation.
  Run them with `npm run test:compiler`.
- [SSR parity tests](packages/compiler-vue/ssr-parity.test.mjs) compare generated
  Go HTML with Vue 3.5.26 for 156 templates across four input states.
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
  output. They capture the original server elements, check that Vue keeps them during
  hydration, then exercise the filter, form controls and scoped styles. They also check that script-like text remains
  data. The fixtures cover missing, null and empty authors, an empty list, escaped
  attributes, Unicode and large string IDs.

## Benchmarks

### HTTP requests per second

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
code units for valid UTF-8. Optional[*string] distinguishes missing, null and empty
strings when decoding into a fresh struct. General optional-value semantics remain open.

Shared TypeScript stays limited to simple presentation logic. Browser behavior and Go services stay
in separate modules. Use one typed client contract with a Go implementation during
SSR and a JS implementation for browser requests. Serialize the initial result once
so hydration doesn't repeat the request.

Keep rendering synchronous. Plan explicit PromiseRoutine operations for asynchronous
work and timers outside rendering, with Go request context propagation. Shared code
should avoid raw Promise helpers and timers. Cancellation and error semantics are
still open.
