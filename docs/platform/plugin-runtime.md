# Runtime plugins and hydration

[go-ssr](../../README.md) / [Documentation](../README.md) / [Platform](../README.md#platform)

Runtime plugins initialize services before route middleware. Each Go or Node
render has its own services. Go also gives navigation data requests their own
services. The browser initializes services once per mounted Vue app. See the [integration guide](integration.md) for plugin discovery and
entry-point wiring.

## Setup order and services

Plugins run in filename order. Numbered files come first, and prefixes sort as
numbers. For example, `2-settings` runs before `10-theme`. A plugin's name
comes from the filename stem, including any numeric prefix. Set `name` in
TypeScript or `Name` in Go to use a stable name when renaming the file.

Use `dependsOn` in TypeScript or `DependsOn` in Go to name providers. The
runtime waits for those plugins to finish and makes their services available
before setup starts. Use `parallel: true` or `Parallel: true` for independent
plugins. The runtime starts ready parallel plugins together until the next
ready sequential plugin. Every plugin in that batch sees the services from
previous batches. The next batch starts once the current batch finishes.

The runtime rejects duplicate names, missing dependencies and dependency
cycles when configuring the app. It rejects duplicate service names during
setup.

A Vue plugin returns its services from `setup`. A consumer lists the provider
in `dependsOn` and uses `ctx.services`. Vue components access the same services
with `usePluginServices()` from `@go-ssr/platform-vue`.

```ts
import { definePlugin } from '@go-ssr/platform-vue'

export default definePlugin({
  name: 'theme',
  dependsOn: ['settings'],
  async setup(ctx) {
    const theme = await ctx.services.settings.loadTheme()
    return { provide: { theme } }
  },
})
```

Shared `.go.ts` plugins can bind literals and `ctx.services.name` reads to local
constants, then publish those values or return them in a `provide` object.
The type generator recognizes a literal object or a constant initialized with
one. It infers each service's TypeScript type from the provider's return type.
Paired TypeScript plugins can also spread object literals or local constants
inside `provide`. Later fields override earlier ones. Generation rejects
spreads whose keys depend on running code.

In `.go.vue` setup, use a named read or destructure the services you need.

```ts
import { usePluginServices } from '@go-ssr/platform-vue'

const services = usePluginServices()
const { greeting } = usePluginServices()
const count = services.count
```

Native rendering supports strings, booleans and numbers inferred from literals
or forwarded services. For a paired plugin restoring dynamic data, declare
a local constant with a scalar type such as `const accountName: string`
and return it in `provide`. Paired Go providers must supply `string`, `bool` and
`float64`, respectively. Missing or mismatched values fail the render.
Keep objects and functions in plugins or ordinary Vue code. Browser-only
providers contribute to `BrowserContext` and are unavailable to shared setup.

A Go plugin returns a `platform.Services` map. Other plugins can read a value
with `ctx.Service(name)`. Go middleware can use `ssr.Service(ctx, name)` and a
native renderer can use `out.Service(name)` on its `*ssr.Buffer`. The embedded
`context.Context` in `PluginContext` carries the host request's cancellation
and values. Use `ctx.WithPinia(fn)` for short synchronous operations on the
request's Pinia root. Run I/O outside that callback. If setup fails or
panics, Go cancels the other plugins in the batch and waits for them to exit.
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
