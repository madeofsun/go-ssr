# go-ssr

**High-performance server-side rendering for frontend applications in Go.**

go-ssr is an **experimental** toolkit that compiles Vue components and shared
TypeScript into native Go functions. Serve fully rendered HTML from a Go HTTP
handler and hydrate the same components in the browser. The production server
runs without Node or a JavaScript engine.

The compiler targets **SSR workloads**. Its [TypeScript subset](docs/compiler/typescript.md)
covers typed data, pure render helpers and [async loaders](docs/data/loaders.md).
Shared code follows a [concurrency safety contract](docs/compiler/typescript.md#generated-go-safety-contract).
Go can run independent sibling setups concurrently within a request while
preserving template order in the rendered HTML.

[Performance](#performance) · [How it works](#how-it-works) · [Limitations](#limitations) · [Integration guide](docs/platform/integration.md) · [Documentation](docs/README.md) · [Examples](#examples)

## Performance

At 16 concurrent connections, the Go server handled **24–37× as many requests
per second** as Vue SSR on Node, depending on the [dashboard page](docs/samples/dashboard.md).
Both servers rendered each page from scratch. The benchmark verified that
their response bodies matched byte for byte.

| Metric across four routes | Vue SSR on Go | Vue SSR on Node |
| --- | ---: | ---: |
| Requests per second | 13,650–21,860 | 439–873 |
| p95 response time | 1.69–2.92 ms | 32.09–55.89 ms |

Each range spans the four route medians from three rounds on an Apple M1 Pro.
One Go process (`GOMAXPROCS=4`) and one Node process used in-memory data.
Timing includes HTTP and state serialization. It excludes upstream calls and
browser hydration. [See the results by route and reproduce the benchmark](docs/performance/dashboard.md#dashboard-results).

## How it works

**Vue is the first supported frontend library.** We chose Vue because its
expressive template language and SSR compiler make it easy to generate
efficient Go code. A `v-for` over an array becomes a Go loop, and static HTML
goes straight into a buffer. [Support for other frontend libraries is planned](ROADMAP.md#frontend-libraries).

Consider a component named `Greeting.go.vue`.

```vue
<script setup lang="ts">
defineProps<{ name: string }>()
</script>

<template>
  <h1>Hello, {{ name }}!</h1>
</template>
```

In an app, import `Greeting.go.vue` wherever you use it. The generator follows
imports from `App.go.vue` and every page to find nested components automatically.
It turns props into Go types and templates into render functions.

To call this component directly from Go, [export it](docs/compiler/api.md#export-a-vue-component)
from the generated `view` package.

```go
var out ssr.Buffer
view.RenderGreeting(&out, &view.GreetingProps{Name: "Ada"})
// out.String() == "<h1>Hello, Ada!</h1>"
```

For a full application, the toolkit connects both sides of the first page load.

- **Build with Vite.** Edit Vue components with hot updates while the dev server rebuilds the Go renderer.
- **Render in Go.** Match routes, run middleware and fetch data in parallel using the HTTP request context. Serve HTML and embedded browser assets from one binary.
- **Hydrate with Vue.** Restore Pinia stores and async component data from the response so the browser can skip duplicate requests.

### Limitations

To render without a JavaScript engine, go-ssr supports **a subset of Vue and
TypeScript** in the `.go.vue` and `.go.ts` code that generates the initial HTML.
Adopting it in an existing app may mean rewriting render logic or moving parts
of the UI to the browser.

- **Data types.** Use typed records with known fields and arrays of one element
  type. The compiler rejects classes and TypeScript index signatures such as
  `[key: string]: number`. Only records can be nullable.
- **Render logic.** Use pure functions and avoid mutating data during rendering.
  Only selected JavaScript operations and library calls have Go equivalents.
  For example, use [`formatFixed(price, 2)`](docs/compiler/typescript.md#deterministic-formatting)
  in place of `price.toFixed(2)`.
- **Vue components.** Use `<script setup lang="ts">` and relative default imports
  for shared `.go.vue` components. You can switch between imported components
  with `:is`, but you can’t look them up by an arbitrary string at runtime.
  Dynamic attribute names are also unsupported. For [async setup](docs/vue/async-setup.md),
  await a typed loader in a top-level `const`.

Browser handlers can still use regular JavaScript through
[`$clientOnly`](docs/vue/client-only.md#browser-handlers-in-shared-components).
Wrap widgets that depend on browser APIs or unsupported libraries in
[`<ClientOnly>`](docs/vue/client-only.md#client-only-components). Only their
fallback appears in the initial HTML.

[Supported TypeScript](docs/compiler/typescript.md) · [Supported Vue templates](docs/vue/components.md#supported-templates) · [Vue compatibility matrix](tests/vue-ssr.md)

## Use go-ssr in your app

Start with the [integration guide](docs/platform/integration.md) to pair the npm packages
with the [Go module](go.mod).

> [!IMPORTANT]
> **Temporary guidance while go-ssr is experimental.** Exclude `.go-ssr/go/`
> from your linters and commit it to your app’s repository. Ask your coding
> agents to [review the generated changes](docs/platform/integration.md#review-generated-go-temporary)
> against your Vue and TypeScript sources. This can catch transpilation bugs
> even when the Go code compiles.

| Tool | Purpose |
| --- | --- |
| [`@go-ssr/platform-vue`](packages/platform-vue) | Connect Vite, code generation and Vue app startup. |
| [`@go-ssr/runtime`](packages/runtime) | Share typed queries, navigation rules and async setup between server and browser. |
| [`@go-ssr/compiler-vue`](packages/compiler-vue) | Compile Vue components, pages and Pinia stores into Go. |
| [`@go-ssr/compiler`](packages/compiler) | Compile shared TypeScript modules independently of Vue. |
| [Go HTTP platform](packages/platform-vue/go) and [Go runtime](packages/runtime/go) | Serve pages with `net/http`, run loaders and render HTML. |

[Vue integration](docs/vue/README.md) · [Roadmap](ROADMAP.md)

## Examples

The [samples](samples) directory contains two demo applications built with go-ssr.
[Run either example locally](docs/samples/running.md) with Node 26 and Go 1.26+.

- [Playground](samples/playground) is a small reading list. Compare a [Vue component](samples/playground/src/components/BookRow.go.vue) with its [generated Go](samples/playground/.go-ssr/go/components/BookRow.vue.go).
- [Dashboard](docs/samples/dashboard.md) is a portfolio demo. Explore file-based routing, Pinia, Vuetify and parallel requests to a sample Go API.

[MIT license](LICENSE) · [Third-party notices](docs/platform/integration.md#license)
