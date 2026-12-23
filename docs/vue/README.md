# Vue integration

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

Vue is the first frontend library supported by go-ssr. Its template language
expresses conditions, loops and dynamic text directly in the markup. Vue’s
SSR compiler turns those constructs into a render function at build time.
[`@go-ssr/compiler-vue`](../../packages/compiler-vue) reads that function and
generates Go code for the supported operations.

## From template to Go

Consider the [greeting component](../../README.md#how-it-works).

```vue
<template>
  <h1>Hello, {{ name }}!</h1>
</template>
```

The generated renderer writes the static HTML directly to the buffer and
escapes the value of `name` as text. Here is the relevant part of the Go output.

```go
out.WriteString("<h1")
out.RootAttrs(attrs, scopeIDs)
out.WriteString(">Hello, ")
out.Text(props.Name)
out.WriteString("!</h1>")
```

The same approach turns `v-if` into a Go conditional and `v-for` over an array
into a Go loop. Vue’s compiler determines where to put whitespace and hydration
markers. The [parity tests](../compiler/api.md#what-must-match) compare the generated
HTML with Vue’s own SSR output.

[Set up a Vue app](../platform/integration.md) or [compile a single component](../compiler/api.md#export-a-vue-component).

## Vue guides

| Task | Guide |
| --- | --- |
| Render shared components | [Templates](components.md#supported-templates) · [Forms and styling](components.md#forms-loops-and-styling) · [Component composition](components.md#composing-components) |
| Keep code in the browser | [Event handlers](client-only.md#browser-handlers-in-shared-components) · [ClientOnly](client-only.md#client-only-components) |
| Handle navigation | [File-based routes](routing.md) · [Middleware](routing.md#navigation-middleware) |
| Share state | [Pinia stores](pinia.md) · [Initialize a store before rendering](pinia.md#loading-a-store-before-rendering) |
| Load data inside a component | [Async setup](async-setup.md#async-component-setup) · [Error boundaries](async-setup.md#component-error-capture) |
| Check compatibility | [Supported Vuetify components](vuetify.md#native-vuetify-subset) · [Vue SSR compatibility matrix](../../tests/vue-ssr.md) |
