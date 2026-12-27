# Routing and middleware

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

Both samples use files under `src/pages/` to define the routes that Go matches
on the first request and Vue Router handles after hydration.

## Playground routing

The playground uses Vue Router 5.7.6. Click a book title, log a reading sprint,
then select **Progress** and **Show unread books**. The shelf layout stays
mounted and the Pinia counter keeps its value across navigation and Back.
A full reload starts a fresh store. Try [unread books](http://127.0.0.1:4174/reading/progress/unread)
or [an unknown page](http://127.0.0.1:4174/reading/archive/missing) directly.

The [Vue Router file-based routing plugin](https://router.vuejs.org/file-based-routing/)
discovers the [playground pages](../../samples/playground/src/pages). A page beside a
folder of the same name is its layout. Each layout can render another
`<RouterView>`, including through a child component. Folders without a layout
do not consume an outlet. An index page fills the outlet at the parent's URL.
An unmatched outlet renders Vue's empty comment.

| File under `src/pages/` | Purpose | Example |
| --- | --- | --- |
| [`[shelf].go.vue`](../../samples/playground/src/pages/%5Bshelf%5D.go.vue) | Shelf layout with shared navigation | All shelf pages |
| [`[shelf]/index.go.vue`](../../samples/playground/src/pages/%5Bshelf%5D/index.go.vue) | Default child | `/reading` |
| [`[shelf]/progress/[[section]].go.vue`](../../samples/playground/src/pages/%5Bshelf%5D/progress/%5B%5Bsection%5D%5D.go.vue) | Optional filter | `/reading/progress` or `/reading/progress/unread` |
| [`[shelf]/books/[id].go.vue`](../../samples/playground/src/pages/%5Bshelf%5D/books/%5Bid%5D.go.vue) | Required book ID | `/reading/books/2` |
| [`[shelf]/[...path].go.vue`](../../samples/playground/src/pages/%5Bshelf%5D/%5B...path%5D.go.vue) | Catch-all with an interactive 404 page | `/reading/archive/missing` |

Add a page under `src/pages/[shelf]/` and run `npm run generate:playground`. The URL comes
from the filename. Use Vue Router's [definePage macro](https://router.vuejs.org/file-based-routing/extending-routes.html)
to give links a short, stable name and pass URL parameters into `defineProps`.
The book page uses `definePage({ name: 'book', props: true })`. The compiler
also accepts the older JSON `<route>` block with `name` and `props`. Use one
declaration per page.

[App.go.vue](../../samples/playground/src/App.go.vue) passes `books` to the shelf
layout, which forwards it to the child outlet. With `props: true` the
component also receives the current location's params. On a layout this can
include child params. Undeclared attributes follow normal Vue inheritance.

| Segment | Example prop | Native Go type |
| --- | --- | --- |
| `[id]` | `id: string` | `string` |
| `[[section]]` | `section?: string` | `*string` |
| `[...path]` or `[[...path]]` | `path: string` or `path?: string` | `string` or `*string` |
| `[ids]+` or `[[ids]]+` | `ids: readonly string[]` or `ids?: readonly string[]` | `[]string` or `*[]string` |
| `[...parts]+` or `[[...parts]]+` | `parts: readonly string[]` or `parts?: readonly string[]` | `[]string` or `*[]string` |

Omitted optional params are `undefined` in Vue and `nil` in Go. A scalar
catch-all captures the entire suffix, including slashes. Repeatable params
split on raw slashes before decoding, so `a%2Fb/c` becomes `['a/b', 'c']`.
The required scalar catch-all can capture the empty string after a slash.

[BookRow.go.vue](../../samples/playground/src/components/BookRow.go.vue) links to a book
with `:to="{ name: 'book', params: { shelf, id: book.id } }"`. Named links
inherit required params and optional parent params. An explicit `null` in
the destination clears an optional param. The shelf index link stays active
on descendant pages. Only an exact match gets `aria-current="page"`.

- [Routing configuration](../../packages/compiler-vue/src/routing.ts) drives both
  Vite's `vue-router/auto-routes` and the standalone Go generator. Builds and
  `npm run typecheck:playground` generate route types in `.go-ssr/typed-router.d.ts`.
  `npm run check:playground:generated` checks for stale Go files without writing output.
- The [compiler](../../packages/compiler-vue/src/router.ts) uses Vue Router's matcher
  at build time for route ranking and path expressions. The [generated Go table](../../samples/playground/.go-ssr/go/router.go)
  compiles these expressions once at startup. Requests run entirely in Go.
  Matching is case-sensitive and strict about trailing slashes.
- The playground HTTP handlers choose a fixture by shelf. Unknown shelves and
  books return 404. The catch-all under a known shelf also returns 404 with
  the layout and working links. Other applications can choose a different
  HTTP status for a catch-all. `/` redirects to `/reading`.
- The [Node reference](../../samples/playground/platform/entry-server.ts) uses fresh memory
  history for each request. The [browser](../../samples/playground/platform/entry-client.ts)
  waits for the initial route before hydrating with web history.
- Use one default outlet per layout depth and whole path segments. Named views,
  custom regular expressions, lazy pages, query-driven rendering, custom
  link slots and dynamic registration are outside the current native subset.

The [dashboard](../samples/dashboard.md) uses the same scanner and middleware with four flat pages.

## Named layouts and page state

Put named layouts in `src/layouts/`. A page selects one with `definePage`.
The layout renders the page through its default `<slot />`. It stays mounted
when the same outlet switches between pages that use that layout.

```vue
<!-- src/layouts/catalog.go.vue -->
<template>
  <main class="catalog"><slot /></main>
</template>
```

```vue
<!-- src/pages/(catalog)/books/[id].go.vue -->
<script setup lang="ts">
definePage({
  name: 'catalog-book',
  props: true,
  meta: {
    layout: 'catalog',
    key: 'path',
    keepAlive: true,
    access: { roles: ['reader'] },
  },
})
const { id } = defineProps<{ id: string }>()
</script>

<template>
  <h1>Book {{ id }}</h1>
</template>
```

The `(catalog)` folder groups files without adding a URL segment or consuming
an outlet. The example page is available at `/books/:id`. The pathless folder
and the named layout can be used independently.

`layout` selects a discovered layout for that route record. Omit it or use
`false` to render the page directly in its outlet. A layout page under
`src/pages/` can still render a nested `<RouterView />`. Each outlet applies the
options on the record it renders.

`key: 'path'` changes the page key when the path changes. Use `key: 'fullPath'`
to include search and fragment changes in the key. A new key mounts a fresh
page. Omitting
`key` or setting it to `false` reuses the page across location changes on its
route record. `keepAlive: true` retains each keyed page instance while the same
outlet and layout remain mounted. Back and Forward restore any cached instance.
These options control browser instance state. Each direct request renders the
matched page with fresh state.

Use strings, finite numbers, booleans, `null`, arrays, and objects of those
values for custom metadata such as `access`. Generated `.go-ssr/application.d.ts`
exports `PageMetadata` indexed by route name and checks layout names and page
options through `RouteMeta`. `meta.middleware` accepts middleware imports.

The platform puts pages under Suspense automatically. The server renders the
resolved page. During browser navigation, Vue keeps the current page visible
until it has resolved the next page's async setup.

## Navigation middleware

Each app uses one Vue Router `beforeEach` guard and the same ordered
rules in [native Go](../../go-forks/vue-router/middleware.go). The playground checks navigation
before loading the shelf or rendering the page. A different section of the
same page, a query change or a Back navigation runs the rules again.

Place rules directly under [src/middleware/](../../samples/playground/src/middleware).
Use an async arrow even for a synchronous check. TypeScript infers the
parameters. This example redirects unrecognized progress sections.

```ts
// src/middleware/validateProgress.go.ts
import { defineRouteMiddleware } from '@go-ssr/runtime/router'

export default defineRouteMiddleware(async (to) => {
  const shelf = to.params.shelf
  if (shelf === undefined) return false
  const section = to.params.section
  if (section !== undefined && section !== 'unread') {
    return { name: 'progress', params: { shelf } }
  }
  return true
})
```

Import named middleware in the page or layout that uses it. Vue Router
extracts the macro at build time. The compiler resolves each import and
emits the ordered Go functions in [router.go](../../samples/playground/.go-ssr/go/router.go).

```vue
<script setup lang="ts">
import validateProgress from '../../../middleware/validateProgress.go'

definePage({
  name: 'progress',
  props: true,
  meta: { middleware: [validateProgress] },
})
</script>
```

1. Global `*.global.go.ts` rules run in filename order.
2. Layout rules run from the outermost layout inward.
3. Page rules run in array order. A rule listed more than once runs at its
   first position. Each rule finishes before the next starts.

| Result | Browser | HTTP request |
| --- | --- | --- |
| `true`, `undefined` or no return | Continue | Continue |
| `false` | Cancel | 404 |
| Internal path or named destination | Redirect | 302 |
| `throw createError({ statusCode: 403, statusMessage: "Denied" })` | Router error | 403 |
| Unhandled failure | Router error | 500 |

Import `createError` from `@go-ssr/runtime/errors` in middleware, shared loaders
or component setup. Use a literal status from 400 to 599 and a public string
message. Keep internal causes and diagnostic details out of the message.

Return decisions directly. The compiler rejects `next`, synchronous callbacks,
string registrations and inline rules. Named redirects require a literal
route name and explicit required params. For string redirects use an absolute
local path with URL-encoded values. Redirects must match a route and cannot
contain fragments. Repeated URLs and chains longer than ten redirects fail.
The server checks each hop and sends a single redirect to the final URL.
Expect the destination's rules to run again when the browser requests it.

- `to` and `from` expose `name`, `path`, `fullPath`, `params` and `query`.
  Global and named middleware use generic read-only maps. Missing keys give
  `undefined`. For repeated keys or repeatable parameters middleware sees
  the first value. A bare query flag gives an empty string. Page props retain
  their generated types and complete arrays.
- Middleware runs during SSR, again before hydration, and on subsequent
  client navigations. `from` is `undefined` on both initial passes and at
  client-only startup. Use `if (import.meta.env.SSR) return true` to skip
  the server or `if (!import.meta.env.SSR) return true` to skip the browser.
  The browser can check URL fragments that never reach the server.
  A blocked initial navigation prevents mounting. An initial browser
  redirect requests the destination's own data before mounting.
- The [request context](../../packages/runtime/go/ssr/setup.go) shares one Pinia root with rendering.
  Read a store using `const counter = useCounterStore()`, even after an await.
  Prefetch [shared server data](../data/queries.md#shared-pinia-colada-queries)
  with `await cache.refresh(cache.ensure(options))`. The browser restores the
  query cache before running this guard. A fresh entry avoids another request.
  Read store and cache values before starting concurrent tasks.
- Use ordinary shared async loaders and `Routine` operations. An HTTP
  disconnect cancels request work. A newer browser guard cancels the previous
  routine. A canceled guard waits for cleanup of the query it started.
  If the guard joined an existing request, it stops waiting immediately
  and leaves that request running. A superseded result cannot redirect
  the new navigation.
- `onBeforeRouteLeave` and `onBeforeRouteUpdate` in a `.go.vue` component
  run only in the browser. The reading list asks before discarding an edited
  title. These callbacks can use browser APIs and client-only imports.

Try `/library` for a global redirect, `/reading/progress/typo` for a named
redirect and `/reading/progress?requireGoal=1` for a Pinia check. Each fresh
request starts at zero sprints. During client navigation the same check
allows entry after five sprints.

## Document head

Call `useHead` in shared component setup. Page metadata describes routing.
Head entries become document elements in Go HTML and in the mounted app.

```ts
import { useHead } from '@go-ssr/runtime/head'

useHead({
  title: 'Book details',
  meta: [{ name: 'description', content: 'Book summary and reviews' }],
  link: [{ rel: 'canonical', href: '/books/1' }],
})
```

Use a literal object and arrays with string values. Read props and refs
inside the object so Vue can update the head when it reuses a page.
For metadata, supply
either `name` or `property` and a `content` value. Later contributions replace
the same metadata key, canonical URL or title. Other links use the pair
of `rel` and `href`. Removing or deactivating a component removes its entries.
The HTML shell supplies the default title.

## Application error page

The consumer fixture registers `src/Error.go.vue` as `errorPage` with `defineApp` and
`vueApp.ErrorPage` as `HandlerOptions.ErrorPage` on the Go host. Declare
`statusCode: number` and `statusMessage: string` as props. Keep this component
independent of application plugins and page data. Go renders it with a fresh
buffer and the browser hydrates it without rerunning failed navigation or setup.
Unhandled internal errors display a generic message. A host-provided
`Page.OnError` takes precedence.
