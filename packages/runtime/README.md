# @go-ssr/runtime

Share typed data requests, navigation rules and async setup between Vue and
the generated Go renderer. Import the helpers you need by subpath.

```ts
import { defineQuery } from '@go-ssr/runtime/data'

export type BookQuery = { id: string }
export type Book = { title: string }

export const loadBook = defineQuery<BookQuery, Book>('/api/books')
```

In a registered `.go.ts` module, the compiler turns this declaration into a
Go function that uses the request context. In the browser, `loadBook({ id: '42' })`
fetches `/api/books?id=42` from the same origin.

[Setup](https://github.com/madeofsun/go-ssr/blob/main/docs/platform/integration.md) · [Data fetching](https://github.com/madeofsun/go-ssr/blob/main/docs/data/queries.md) · [Async loaders](https://github.com/madeofsun/go-ssr/blob/main/docs/data/loaders.md) · [Routing](https://github.com/madeofsun/go-ssr/blob/main/docs/vue/routing.md) · [Go runtime](https://github.com/madeofsun/go-ssr/tree/main/packages/runtime/go)
