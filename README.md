# go-ssr

**High-performance server-side rendering for frontend applications in Go.**

go-ssr is a toolkit that compiles shared components and TypeScript into native
Go functions. Serve fully rendered HTML from a Go HTTP handler and hydrate
the same components in the browser. The production server runs without Node
or a JavaScript engine.

> [!IMPORTANT]
> **Temporary guidance while go-ssr is experimental.** Exclude `dist-go/`
> from your linters and commit it to your app’s repository. Ask your coding
> agents to [review the generated changes](docs/platform/integration.md#review-generated-go-temporary)
> against your Vue and TypeScript sources. This can catch transpilation bugs
> even when the Go code compiles.

**Vue is the first supported frontend library.** We chose Vue for its expressive
template language and the way its SSR compiler translates templates into
rendering operations. Those operations map directly to efficient Go code.
For example, `v-for` becomes a Go loop and static HTML goes straight into a
buffer. [Support for other frontend libraries is planned](ROADMAP.md#frontend-libraries).

[Use go-ssr in your app](docs/platform/integration.md) · [Documentation](docs/README.md) · [Benchmarks](docs/performance/dashboard.md#dashboard-results) · [Examples](#examples)

## How it works

Here’s how the [Vue integration](docs/vue/README.md) compiles a component named `Greeting.go.vue`.

```vue
<script setup lang="ts">
defineProps<{ name: string }>()
</script>

<template>
  <h1>Hello, {{ name }}!</h1>
</template>
```

At build time, the compiler turns props into Go types and the template into
a render function. [Export the component](docs/compiler/api.md#export-a-vue-component)
from the generated `view` package and call it from Go.

```go
var out ssr.Buffer
view.RenderGreeting(&out, &view.GreetingProps{Name: "Ada"})
// out.String() == "<h1>Hello, Ada!</h1>"
```

For a full application, the toolkit connects both sides of the first page load.

- **Build with Vite.** Edit Vue components with hot updates while the dev server rebuilds the Go renderer.
- **Render in Go.** Match routes, run middleware and fetch data in parallel using the HTTP request context. Serve HTML and embedded browser assets from one binary.
- **Hydrate with Vue.** Restore Pinia stores and async component data from the response so the browser can skip duplicate requests.

## Performance

The generated Go server handled **13,650 to 21,860 requests per second**
across four pages of the [dashboard example](docs/samples/dashboard.md) at 16 concurrent
connections. The benchmark checked that Go and Vue SSR on Node returned
byte-for-byte identical responses. Both rendered each page from scratch.

| Metric across four routes | Go SSR | Vue SSR on Node |
| --- | ---: | ---: |
| Requests per second | 13,650–21,860 | 439–873 |
| p95 response time | 1.69–2.92 ms | 32.09–55.89 ms |

Each range spans the four route medians from three rounds on an Apple M1 Pro.
One Go process (`GOMAXPROCS=4`) and one Node process used in-memory data.
Timing includes HTTP and state serialization. It excludes upstream calls and
browser hydration. [See the results by route and reproduce the benchmark](docs/performance/dashboard.md#dashboard-results).

## Use go-ssr in your app

Start with the [integration guide](docs/platform/integration.md) to pair the npm packages
with the [Go module](go.mod). Use `.go.vue` and `.go.ts` for the
[supported Vue](docs/vue/components.md) and [TypeScript](docs/compiler/typescript.md) code
you want to compile. Keep browser-only widgets in regular `.vue` files
behind [`<ClientOnly>`](docs/vue/client-only.md#client-only-components).

| Tool | Purpose |
| --- | --- |
| [`@go-ssr/platform`](packages/platform) | Connect Vite, code generation and Vue app startup. |
| [`@go-ssr/runtime`](packages/runtime) | Share typed queries, navigation rules and async setup between server and browser. |
| [`@go-ssr/compiler-vue`](packages/compiler-vue) | Compile Vue components, pages and Pinia stores into Go. |
| [`@go-ssr/compiler`](packages/compiler) | Compile shared TypeScript modules independently of Vue. |
| [Go HTTP platform](packages/platform/go) and [Go runtime](packages/runtime/go) | Serve pages with `net/http`, run loaders and render HTML. |

[Vue compatibility matrix](tests/vue-ssr.md) · [Roadmap](ROADMAP.md)

## Examples

The [samples](samples) directory contains two demo applications built with go-ssr.
[Run either example locally](docs/samples/running.md) with Node 26 and Go 1.26+.

- [Playground](samples/playground) is a small reading list. Compare a [Vue component](samples/playground/src/components/BookRow.go.vue) with its [generated Go](samples/playground/dist-go/components/BookRow.vue.go).
- [Dashboard](docs/samples/dashboard.md) is a portfolio demo. Explore file-based routing, Pinia, Vuetify and parallel requests to a sample Go API.

[MIT license](LICENSE) · [Third-party notices](docs/platform/integration.md#license)
