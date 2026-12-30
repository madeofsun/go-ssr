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
  custom regular expressions, query-driven rendering, custom
  link slots and dynamic registration are outside the current native subset.

The [dashboard](../samples/dashboard.md) uses the same scanner and one navigation loader across four flat pages.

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

Import `Layout` and `Page` from `@go-ssr/platform-vue` and render
`<Layout><Page /></Layout>` in the root. When a page omits `meta.layout`,
`Layout` uses `src/layouts/default.go.vue` if it exists. Set `layout: false`
to skip the layout or specify a layout name. Pages that share a layout retain
its state. Use `Page` for nested outlets with page caching and Suspense.
`RouterView` keeps Vue Router's standard behavior.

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

## Route delivery

The client build uses `importMode: 'async'` by default. Go reads
`dist/client/route-assets.json` and adds module preloads and stylesheet links
for the matched page and its parent layouts to the document head.
The browser discovers these assets before Vue Router runs and hydrates the
server-rendered page once the initial navigation is ready.

Set `importMode: 'sync'` in `defineProject` to bundle pages with the client
entry. If you call `vueGo` directly, pass the same option there.
Choose the mode for the whole application. The
[dashboard measurements](../performance/route-assets.md) compare both modes.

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
| `throw createError({ status: 403, message: "Denied" })` | Router error | 403 |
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
import { useHead } from '@unhead/vue'

useHead({
  title: 'Book details',
  meta: [{ name: 'description', content: 'Book summary and reviews' }],
  link: [{ rel: 'canonical', href: '/books/1' }],
})
```

An inline `useHead({ title: article.value?.title ?? 'News' })` reads the
settled query on the server and tracks changes on a reused page. A separate
`const title = article.value?.title ?? 'News'` captures the setup value.
Use a getter or ref to track changes in `useSeoMeta` and `useHeadSafe`.

The HTML shell supplies the default title. Use a string or a function such as
`titleTemplate: title => title ? title + ' | Shop' : 'Shop'` to format the
final title. Declare meta, link, style, script and noscript entries in arrays.
Use an object for base, htmlAttrs and bodyAttrs. Static tag priorities,
explicit keys and groups of Open Graph images are resolved in component order.
The compiler uses Unhead to normalize attributes and filter `useHeadSafe`.
Native rendering checks request-dependent URLs and JSON. Keep executable
scripts, raw HTML and CSS limited to trusted application content. For JSON-LD,
use `{ type: 'application/ld+json', textContent: { name: props.title } }`.

Use `useSeoMeta` for SEO fields. For example, a page can use a query result
for the title and the alt text of its cover image.

```ts
import { useSeoMeta } from '@unhead/vue'

useSeoMeta({
  title: () => book.value?.title ?? 'Book details',
  titleTemplate: '%s | Library',
  ogSiteName: 'Library',
  ogImage: {
    url: () => book.value?.cover ?? '/covers/default.png',
    width: 1200,
    height: 630,
    alt: () => book.value?.title ?? 'Book cover',
  },
  robots: { index: true, follow: true },
})
```

The compiler uses Unhead to turn the field names into tags such as
`property="og:site_name"`. Go fills in their values for each request.
Write image objects and arrays directly in the call. Unhead combines
structured `robots` directives at build time, so their fields must be literals.
For a policy that varies by request, use a getter returning the complete
string, such as `robots: () => props.draft ? 'noindex' : 'index, follow'`.

## Application error page

The consumer fixture registers `src/Error.go.vue` as `errorPage` with `defineApp` and
`vueApp.ErrorPage` as `HandlerOptions.ErrorPage` on the Go host. Declare
`status: number`, optional `statusText?: string` and `message: string` as props. Keep this component
independent of application plugins and page data. Go renders it with a fresh
buffer and the browser hydrates it without rerunning failed navigation or setup.
Unhandled internal errors display a generic message.

The Go navigation handler returns the same HTTP status and public fields as
JSON in `{ "error": { "status": 403, "message": "Access denied" } }`.
A host-provided `Page.OnError` takes precedence. For a custom response, the
browser uses the message only when the JSON error status matches the HTTP
status. Other response bodies stay out of the error page.

Use `Page.WriteError` in `Prepare`, `Document` or `OnError` to send a mapped
public error in the format of the current handler. A configured error page
also handles unmatched document routes. By default, a router error displays
that page. Set `navigationErrors: 'inline'` when your app provides its own
`router.onError` recovery UI and keeps the previous route mounted.

## Navigation loaders

Use a navigation loader when a route needs several shared Colada queries. The
Go host runs the loader before it renders the initial document. On later
navigations, the browser requests every affected loader in one HTTP call.
Independent loaders run concurrently. Queries for the same key share the
request's cache, including across nested layouts and page setup.

Declare named loaders in `src/loaders/*.go.ts`. Import `defineColadaLoader`
from Vue Router and return the shared query options. The optional
`routeLocation` helper normalizes repeated parameters and query keys to
their first value, matching the Go route.

```ts
import { defineColadaLoader } from 'vue-router/experimental/pinia-colada'
import { routeLocation } from '@go-ssr/runtime/router'
import { productOptions } from '../core/product.go'

export const useProduct = defineColadaLoader(destination => {
  const to = routeLocation(destination)
  return productOptions(to.params.id ?? '')
})
```

Register one or more loaders in the page's `definePage` call. A loader
composable exposes the reactive Colada state. Components can also read the
same entries with `useQuery` or `useSuspenseQuery`.

```ts
import { useProduct } from '../loaders/product.go'

definePage({ name: 'product', meta: { loaders: [useProduct] } })
const { data, isLoading, error } = useProduct()
```

A lazy page can also re-export named loaders from a regular `<script lang="ts">`
block. For example, `export { useProduct, useReviews } from '../loaders/product.go'`
registers both loaders. A loader registered both ways runs once.

To derive one query from another, await the first loader in the second
loader's query. Give each a distinct key. Use Vue Router's `reroute` to
cancel a navigation or redirect to an internal route. Interrupted results
stay out of the active cache.

```ts
import { reroute } from 'vue-router/experimental'

export const useProductLabel = defineColadaLoader(to => ({
  key: ['product-label', to.fullPath],
  query: async () => {
    const product = await useProduct()
    if (product.archived) reroute('/archive')
    if (product.hidden) reroute(false)
    return product.name
  },
}))
```

Navigation waits for the selected reads. Use `{ server: false }` for a
browser-only loader. During hydration its `data` ref stays `undefined` until
the component mounts. On later navigations, setup sees the loaded value.
The browser sends the JSON array of selected route names
in `x-route-loaders` to `/__data/`. Mount the Go handlers with
`handlers.Mount(mux)` or protect both page handlers as shown in the
[host integration guide](../platform/integration.md).

The Go handler validates the selected names against the destination's matched
records. It runs the route's full middleware chain even when the browser
requests only a child loader. Loader modules can use shared read-only helpers
and Colada queries. Legacy `defineLoader` functions return `void` and handle optional query failures with
`Routine.result()` or `try` and `catch`. The browser receives a generic query
error alongside the successful query snapshots if the loader handles a query
failure.

The compiler records route reads when the Go loader runs. A read of
`to.query.currency` tracks the key even when it is absent. A dynamic lookup
such as `to.query[key]` tracks the entire query collection. `to.name`, `to.path`,
and `to.fullPath` track those fields. `to.fullPath` includes the query string.
Changing an unobserved input such as `tab` skips the data request. Each
successful run replaces the previous dependencies, so branch changes can
change the keys that cause a rerun.

Use Colada's `invalidateQueries()` after mutations and `refetch()` to repeat
one read. A query invalidation leaves unrelated loaders untouched.
