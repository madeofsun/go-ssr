# Runtime plugins and hydration

[go-ssr](../../README.md) / [Documentation](../README.md) / [Platform](../README.md#platform)

Runtime plugins initialize services before route middleware. Each Go or Node
render has its own services. Go also gives navigation data requests their own
services. The browser initializes services once per mounted Vue app. See the [integration guide](integration.md) for plugin discovery and
entry-point wiring.

## Setup order and services

Plugins start in alphabetical filename order among those ready to run.
For example, `10-theme` sorts before `2-settings`. The filename stem is the
default plugin name. Set `name` or Go's `Name` to keep it stable across renames.

Declare provider dependencies with `dependsOn` or Go's `DependsOn`. A parallel
plugin lets the next independent plugin start immediately. Its dependents
can start as soon as it finishes, even if another parallel plugin is busy.
Setup sees injections from completed providers. Reading an undeclared
dependency is possible if its provider already finished, so declare every
provider you rely on.

The runtime rejects duplicate names, missing dependencies and dependency
cycles when configuring the app. It rejects duplicate service names during
setup. If setup fails, the runtime cancels the other running plugins and
waits for them to finish. Pass `ctx.signal` to cancellable work so it stops
on a sibling failure or when the caller cancels the request.

A Vue plugin returns its services from `setup`. A consumer lists the provider
in `dependsOn` and uses `ctx.injections`. Vue components access the same services
through `$injections` in setup and templates.

```ts
import { definePlugin } from '@go-ssr/platform-vue'

export default definePlugin({
  name: 'theme',
  dependsOn: ['settings'],
  async setup(ctx) {
    const theme = await ctx.injections.settings.loadTheme()
    return { provide: { theme } }
  },
})
```

Shared `.go.ts` plugins can bind literals and `ctx.injections.name` reads to local
constants, then publish those values or return them in a `provide` object.
The type generator recognizes a literal object or a constant initialized with
one. It infers each service's TypeScript type from the provider's return type.
Paired TypeScript plugins can also spread object literals or local constants
inside `provide`. Later fields override earlier ones. Generation rejects
spreads whose keys depend on running code.

In `.go.vue` setup, use a named read or destructure the services you need.

```ts
const { greeting } = $injections
const count = $injections.count
const label = $injections.user.name
const price = $injections.formatPrice(100)
```

Native rendering supports scalars, known object fields and functions from
paired plugins. The compiler asks TypeScript for the function signature,
including the inferred return type. It can follow imported functions and
type aliases without executing the plugin.

```ts
export default definePlugin({
  setup() {
    const formatPrice = (value: number) => 'USD ' + String(value)
    return { provide: { formatPrice } }
  },
})
```

Provide a matching Go function for each service used during SSR.

| TypeScript signature | Go signature |
| --- | --- |
| `(value: number) => string` | `func(float64) string` |
| `(names: string[]) => number[]` | `func([]string) []float64` |
| `(books: readonly Book[]) => Book[]` | `func([]Book) []Book` |
| `(books?: Book[]) => number` | `func(*[]Book) float64` |
| `(ids: string[]) => Promise<Book[]>` | `func(context.Context, []string) ([]Book, error)` |
| `(name: string) => string \| undefined` | `func(string) *string` |

These calls follow the [package integration rules](../compiler/integrations.md).
Optional and defaulted parameters on injected functions use pointers.
Omitting a trailing argument or passing `undefined` sends nil. The paired Go
provider applies the default when it receives nil, preserving an explicit
empty string, zero or false. A required `string | undefined` parameter still
requires an argument. For a record, use a pointer to a
Go struct whose exported fields match the declaration order, names and
types. For example, `{ id: string, title: string }` maps to
`*struct { ID string; Title string }`. A named Go struct with that layout
works too. A nullable record uses the same pointer with nil representing
`null`. Each injected function needs a single non-generic signature.

An injection can provide an array directly, as in `$injections.books`, or
use one as a function argument or result. For `type Book = { title: string }` in
TypeScript, declare `type Book struct { Title string }` in Go. A provider can
accept and return `[]Book`, including inside another record. An optional
array uses `*[]Book` so an omitted argument stays distinct from an empty
array. Elements must be present. The runtime checks the element type even
when the array is empty.

[Recursive records](../compiler/typescript.md#recursive-records) can pass
through `$injections` as values, arguments and results. For a category tree,
the paired Go provider can use its own named type.

```go
type Category struct {
    Label    string
    Children []Category
}
```

For example, pair `(root: Category) => Category[]` with
`func(root *Category) []Category`. Two branches may share a leaf. A child
that points back to an ancestor creates a cycle and cannot be hydrated.

For a service returning `Promise<T>`, provide a Go function taking
`context.Context` before its arguments and returning `(T, error)`. Await it
directly in a shared loader or in setup under Suspense. The native provider
receives the current task's cancellation and deadline. After an `await`,
a loader can still read synchronous injections and call helpers that use
them. Each concurrent task reports its own provider errors. As with other setup
loaders, only public JSON results belong in the hydration payload. Hydration
consumes the saved result once. Later mounts call the browser provider.
Cancellation suppresses a late result. An ordinary JavaScript promise may
continue running until the provider finishes.

Use type annotations when restoring dynamic data. Missing or mismatched
Go services fail the render. Browser-only providers contribute to
`BrowserContext` and are unavailable to shared setup.

A Go plugin returns a `platform.Services` map. Other plugins can read a value
with `ctx.Service(name)`. Go middleware can use `ssr.Service(ctx, name)` and a
native renderer can use `out.Service(name)` on its `*ssr.Buffer`. The embedded
`context.Context` in `PluginContext` carries the host request's cancellation
and values. Use `ctx.WithPinia(fn)` for short synchronous operations on the
request's Pinia root. Run I/O outside that callback. If setup fails or
panics, Go cancels the other running plugins and waits for them to exit.
Pass the context to blocking operations so they can stop promptly.

## Select public hydration state

Use a package-qualified key such as `example-theme:settings` for each public
value. Keys must be unique within the application. Write JSON values suitable
for anyone who can read the page. Services stay in the application unless a
plugin explicitly selects their data for hydration.

| Phase | TypeScript | Go |
| --- | --- | --- |
| Capture state during setup | `ctx.publish(key, value)` | `ctx.Publish(key, value)` |
| Collect state after a successful document render | `ctx.afterRender(key, collect)` | `ctx.AfterRender(key, collect)` |
| Read state during browser setup | `ctx.read<T>(key)` | |

`publish` captures the JSON value at the time of the call. `afterRender`
registers a function that runs after component rendering, while the document
is still buffered. The JavaScript collector can return a promise. The Go
collector returns `(any, error)`. A failed collector prevents the SSR document
from being sent.

Browser setup reads both kinds of state before the first navigation. `read`
returns `undefined` if the page has no value for that key. Only SSR collects
state through the registration calls. A plugin that runs in a client-only shell
can initialize any missing state locally.

## Hydrate a Pinia adapter

An external integration can select state from its own Pinia root and restore
it before dependent plugins or components use the stores.

```ts
import { createPinia, type Pinia } from 'pinia'
import { definePlugin } from '@go-ssr/platform-vue'

export default definePlugin({
  name: 'library-pinia',
  setup(ctx) {
    const pinia = createPinia()
    const state = ctx.read<Pinia['state']['value']>('library:pinia')
    if (state) pinia.state.value = state

    ctx.afterRender('library:pinia', () => pinia.state.value)
    return { provide: { libraryPinia: pinia } }
  },
})
```

A paired Go plugin can create a `pinia.Root`, provide it under `libraryPinia`,
and register a collector that returns `root.State()` under `library:pinia`.
Consumers pass that root to the library's stores.

When the adapter owns all store hydration, set `state.Stores = nil` in
`page.Dehydrate` and pass `{ serializeStores: false }` to Node's `renderPage`.
Both renderers omit the built-in Pinia script. The browser uses the plugin
snapshot to recognize the server-rendered page and retain the DOM.

The browser test exercises
this pattern with real Pinia and checks that Vue retains the SSR DOM.
[Test fixture](../../packages/platform-vue/tests/fixtures/plugin-pinia.mjs)
