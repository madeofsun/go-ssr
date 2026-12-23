# @go-ssr/platform

Add native Go server-side rendering to a Vue app. This package connects Vite
to the go-ssr compiler and Go HTTP server. Keep Vue hot updates during development
and serve rendered pages and browser assets from a single Go binary in production.

Add the preset to `vite.config.ts`.

```ts
import { vueGo } from '@go-ssr/platform/vite'

export default vueGo({ root: new URL('./', import.meta.url) })
```

Pair the preset with a [generator](https://github.com/madeofsun/go-ssr/blob/main/docs/platform/integration.md#generate-go)
and a [Go HTTP handler](https://github.com/madeofsun/go-ssr/tree/main/packages/platform/go).
Use `defineApp` to share the root component, routes and middleware across entry points.

[Installation and setup](https://github.com/madeofsun/go-ssr/blob/main/docs/platform/integration.md) · [Development server](https://github.com/madeofsun/go-ssr/blob/main/docs/samples/running.md#development-servers) · [Dashboard example](https://github.com/madeofsun/go-ssr/tree/main/samples/dashboard)
