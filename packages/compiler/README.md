# @go-ssr/compiler

Compile typed records, pure functions and async loaders from shared `.go.ts`
modules into Go source. Use this package on its own when you want to share
TypeScript logic with a Go service without bringing in Vue.

```ts
import { compile } from '@go-ssr/compiler'

const go = compile({
  packageName: 'catalog',
  modules: {
    'src/books.go.ts': 'export type Book = { title: string }',
  },
})
```

`compile` returns a Go source string. Use `compileFiles` and `writeGenerated`
to generate a package on disk. Compilation requires Node 26+ and the Go toolchain.

[Setup](https://github.com/madeofsun/go-ssr/blob/main/docs/platform/integration.md) · [Compiler guide](https://github.com/madeofsun/go-ssr/blob/main/docs/compiler/api.md) · [Supported TypeScript](https://github.com/madeofsun/go-ssr/blob/main/docs/compiler/typescript.md) · [Project overview](https://github.com/madeofsun/go-ssr)
