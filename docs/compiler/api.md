# Compile TypeScript and Vue to Go

[go-ssr](../../README.md) / [Documentation](../README.md) / [Compiler](../README.md#compiler)

Use the [app generator](../platform/integration.md#generate-go) for a Vue project. Use the compiler APIs
directly when you need to supply sources in memory or control the output layout.

## Compiling shared TypeScript without Vue

Use [`@go-ssr/compiler`](../../packages/compiler/src/index.ts) for shared `*.go.ts`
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

The standalone compiler exports named TypeScript exports as Go identifiers.
After importing the generated package as `catalog`, call
`catalog.Title(&catalog.Book{Title: "Dune"})`. Declare records used by
external Go callers with `export type` or `export interface`. Private
declarations are scoped to their source module. With `compileFiles`, separate
directories can each export a type named `Item`. With `compile`, all modules
share one Go package, so public names must be distinct.

Use [`@go-ssr/compiler-vue`](../../packages/compiler-vue/src/index.ts) for components,
Pinia stores, route middleware, browser-only code and Vite integration.
It uses the same shared compiler and accepts components and pages alongside
the TypeScript modules.

## Export a Vue component

For a standalone component like [Greeting.go.vue](../../README.md#how-it-works),
set `exported: true` so Go code outside the generated package can call the
renderer. From the directory containing the component, run this script with Node.

```js
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { compile } from '@go-ssr/compiler-vue'

const filename = 'Greeting.go.vue'
const source = readFileSync(filename, 'utf8')
const go = compile({
  packageName: 'view',
  components: { Greeting: { filename, source, exported: true } },
})

mkdirSync('view', { recursive: true })
writeFileSync('view/greeting.go', go)
```

Import `view` from your Go module and `ssr` from
`github.com/madeofsun/go-ssr/packages/runtime/go/ssr`. The generated
`RenderGreeting` function takes a buffer and a pointer to `GreetingProps`.
For a full application the [platform generator](../platform/integration.md#generate-go)
exports the root `App` component automatically.

For custom builds, pass a synchronous `readComponent(filename)` function to
`compile` or `compileFiles` to load imported children. It receives a normalized
project-relative path such as `src/components/BookRow.go.vue` and returns the
Vue source as a string. The compiler reuses sources supplied in `components`
and reads each additional file once. Without this callback, supply all component
sources in memory.

## Compiling setup and templates

1. [generate.mjs](../../samples/playground/platform/generate.mjs) supplies shared `*.go.ts` modules,
   the root component and pages. The [setup pass](../../packages/compiler-vue/src/setup.ts)
   follows relative `*.go.vue` imports after removing browser-only code. It reads type
   declarations, imports and pure functions. It generates Go structs with JSON tags
   and per-render locals. [render.go](../../samples/playground/platform/render/render.go) passes
   the platform buffer and request data to the generated root component.
2. At build time Vue compiles each template to its SSR render function. The
   [generator](../../packages/compiler-vue/src/index.ts) parses that function as an AST,
   translates supported operations into Go and [links and formats each file](../../packages/compiler/go/gofiles/main.go). Vue controls whitespace,
   escaping of static text, fragment markers and conditional comments. Keep Vue's
   compiler and runtime pinned together because the generator depends on the
   emitted helper calls.
3. After editing shared sources, run `npm run generate:playground` for the playground or
   `npm run generate:dashboard` for the dashboard. Generation updates
   changed files and removes obsolete compiler output. Use `npm run check:playground:generated`
   or `npm run check:dashboard:generated` to report missing, changed and obsolete
   files without writing to `.go-ssr/go/`. Go tests can use the generated packages without Vite or Node.

## What must match

An integration should accept the same TypeScript operations as an equivalent
direct call whenever the compiler can preserve their behavior in Go. Reuse
the compiler's type resolution, argument checks and Go representations.
When a boundary prevents a safe translation, report the specific mismatch
where shared code uses the value. For example, [injected functions](../platform/plugin-runtime.md#setup-order-and-services)
and imported package functions use the same signature checks.

When the structure of a call is known at build time, prefer the upstream
library's public utilities for the parts they can resolve. Leave application
expressions for Go to evaluate per request. For example, the
[SEO compiler](../../packages/compiler-vue/src/seo-meta.ts) gives Unhead the
shape of a [`useSeoMeta` call](../vue/routing.md#document-head) with a reference
for each dynamic field. Unhead determines the tags and their order. Go reads
the current values and merges entries from the components that render.
The [head tests](../../packages/platform-vue/tests/head.test.mjs) compare
the same generated renderer with Vue SSR across different inputs.

- [index.go.vue](../../samples/playground/src/pages/%5Bshelf%5D/index.go.vue) uses typed props, a computed list,
  a nested component, conditional content and a client-side filter. The Go version
  renders the initial unfiltered state. Vue takes over interactivity in the browser.
- [Compiler tests](../../packages/compiler-vue/tests/compiler.test.ts) build and run a separate
  template against Vue SSR and check that unsupported templates fail compilation.
  Run them with `npm run test:compiler`.
- [SSR parity tests](../../packages/compiler-vue/tests/ssr-parity.test.ts) compare generated
  Go HTML and Teleport targets with Vue 3.5.48 for 368 templates across four input states.
  Run `npm run test:parity` for the comparisons and offline mapping checks.
  See [Maintaining the matrix](../../ROADMAP.md#maintaining-the-matrix) to verify
  the inventory against a Vue checkout or update it for a new release.
- [Inputs](../../tests/fixtures) are JSON. [Expected HTML](../../tests/expected) is the exact
  UTF-8 output of Vue's renderToString, without the page shell or trailing newline.
  Preserve the fragment and conditional comments. Review any changes to these files
  against the pinned Vue renderer before accepting them.
- [Go tests](../../samples/playground/platform/render/render_test.go) and [Vue tests](../../tests/reference.test.mjs)
  compare output with those files. Run `npm run test:go` independently of Vite.
- [Browser tests](../../tests/hydration.test.mjs) compare both HTTP responses to live Vue
  output. They check that only the client-only fallback is replaced after hydration,
  then exercise the filter, form controls, print action, scoped styles and the
  shared Pinia counter and parent progress bar. They also check that script-like text remains
  data. The fixtures cover missing, null and empty authors, an empty list, escaped
  attributes, Unicode and large string IDs.
