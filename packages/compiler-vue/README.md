# @go-ssr/compiler-vue

Generate native Go renderers from Vue single-file components. This package
[translates Vue’s SSR compiler output into Go](https://github.com/madeofsun/go-ssr/blob/main/docs/vue/README.md)
and supports shared `.go.vue` templates, file-based routes and Pinia Setup Stores.
Use it directly when you control the build inputs.

```ts
import { compile } from '@go-ssr/compiler-vue'

const go = compile({
  packageName: 'view',
  components: {
    App: {
      filename: 'App.go.vue',
      source: '<template><h1>Books</h1></template>',
      exported: true,
    },
  },
})
```

The generated Go source exports `RenderApp`. For a Vite app, use the
[platform generator](https://github.com/madeofsun/go-ssr/blob/main/docs/platform/integration.md#generate-go)
to discover pages, follow component imports and write Go files.

[Setup](https://github.com/madeofsun/go-ssr/blob/main/docs/platform/integration.md) · [Compiler guide](https://github.com/madeofsun/go-ssr/blob/main/docs/compiler/api.md) · [Supported templates](https://github.com/madeofsun/go-ssr/blob/main/docs/vue/components.md#supported-templates) · [Vue compatibility](https://github.com/madeofsun/go-ssr/blob/main/tests/vue-ssr.md)
