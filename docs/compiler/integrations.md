# Compiler integrations

[go-ssr](../../README.md) / [Documentation](../README.md) / [Compiler APIs](api.md)

A compiler integration maps a JavaScript package entry point to a Go package
already installed in the project. Named imports keep their ordinary JavaScript
meaning in the browser. The compiler resolves each import's original export
and emits the paired Go name for SSR.

```ts
import type { CompilerIntegration } from '@go-ssr/compiler'

export const labels = {
  source: '@example/labels/format',
  goImport: 'example.org/team/labels/format',
  include: ['label', 'prefix'],
  overrides: { label: 'MakeLabel' },
} satisfies CompilerIntegration
```

With this registration, `import { label as format, prefix } from '@example/labels/format'`
uses `MakeLabel` and `Prefix` in Go.

Pass an `integrations` array to `compile` or `compileFiles`. A standalone Vite
setup passes the same array to `vueGoBoundaries` and the Go generator. Set
`root` when invoking the compiler outside the application directory so it
resolves the JavaScript and Go packages from the application.

| Field | Contract |
| --- | --- |
| `source` | Exact package entry point or subpath used by the named import. |
| `goImport` | Installed Go package import path. |
| `include`, `exclude` | Optional export names to allow or disallow. Use one list. |
| `overrides` | Overrides for individual Go identifiers. The default capitalizes the first character and maps `id` to `ID`. |
| `types` | Optional URL or project-relative path to an external module declaration in a `.d.ts` file. Omit it to resolve types from the JavaScript package. |
| `components` | Vue export names mapped to their renderer options. |

The compiler checks Go implementations of exports used during SSR. An
exported TypeScript value maps to a Go constant or variable. A TypeScript
function maps to a synchronous Go function with one result. Shared callers
must supply all arguments, including any optional or defaulted parameters.
Supported data includes strings, booleans, numbers,
scalar arrays, and optional values. A TypeScript `number` maps to Go
`float64`. Bind the same semantics in the browser and in Go, including
the behavior of values read across concurrent SSR requests.

## Vue renderer contracts

For a component, TypeScript supplies the props and named slots. A component
constructor can declare `$props` and `$slots` on its instance. A functional
component uses its first parameter for props and `context.slots` for slots.

```ts
export declare const Panel: new () => {
  $props: { title: string }
  $slots: {
    default(): unknown
    footer?(): unknown
  }
}
```

```go
type PanelProps struct {
	Title string
}

func Panel(out *ssr.Buffer, props PanelProps, attrs ssr.Attrs, slots ssr.Slots) {
	out.WriteString("<section")
	out.Attrs(attrs)
	out.WriteString("><h2>")
	out.Text(props.Title)
	out.WriteString("</h2>")
	out.Slot(slots.Get("default"), "", nil)
	out.Slot(slots.Get("footer"), "", nil)
	out.WriteString("</section>")
}
```

The props type uses the Go renderer name followed by `Props`. A renderer
with no props uses `struct{}`. The compiler checks required props, Go field
types, static literal props, and required unscoped slots. Renderers receive
fallthrough attributes independently from props. Set `attributes` to an
allowlist of attribute names or to `true` for general fallthrough and scoped
style attributes. Set `listeners` to an allowlist of Vue handler prop names
such as `onClick`, or to `true` if all browser listeners are supported.

The dashboard registers a restricted contract for its Vuetify renderers and
tests the rendered DOM against Vue. An integration maintainer defines version
support and verifies equivalent HTML and hydration for every supported export.
[Vuetify example](../vue/vuetify.md)
