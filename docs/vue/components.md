# Vue components

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

Use `*.go.vue` for components that render in Go and hydrate in the browser.
Keep browser interactions in [handlers](client-only.md#browser-handlers-in-shared-components)
or put a plain `.vue` subtree inside [ClientOnly](client-only.md#client-only-components).

## Module boundaries

| Module | Examples | Allowed project imports |
| --- | --- | --- |
| Native shared | `App.go.vue`, `reading.go.ts` | Imported shared components, registered TypeScript modules, supported Vue APIs, [Pinia stores](pinia.md), paired runtime helpers and the [Vuetify subset](vuetify.md#native-vuetify-subset) |
| [Browser-only bindings](client-only.md#browser-handlers-in-shared-components) | `increment`, `history` | Shared and client modules, browser dependencies |
| [Browser-only Vue](client-only.md#client-only-components) | `DashboardDialog.vue`, `PrintList.vue` | Shared and client modules, browser dependencies and other plain Vue components within this subtree |
| Ordinary shared JS | `app.ts` | Shared modules including native sources and ordinary JS libraries |
| Client only | `entry-client.ts`, `*.client.ts`, `client/` | Shared and client modules, browser dependencies |
| Server only | `entry-server.ts`, `*.server.ts`, `server/` | Shared and server modules, Node dependencies for the reference build |

Use `import type { Book } from '../core/reading.go'` for `reading.go.ts` and
`import BookRow from '../components/BookRow.go.vue'` for the component.
Project components rendered on the server must end in `.go.vue`. Plain
`.vue` components enter the app through a `ClientOnly` default slot.
TypeScript opts into native compilation with `.go.ts`.
The [generator](../platform/integration.md#generate-go) follows relative default imports
of `.go.vue` files under `src/` from the root component and pages. Different parents
can use different local names for the same file. Each file compiles once.
List shared TypeScript modules in [generate.mjs](../../samples/playground/platform/generate.mjs).
Use plain TypeScript for platform code such as [app.ts](../../samples/playground/platform/app.ts).

Both the native compiler and the
[Vite plugin](../../packages/compiler-vue/src/boundaries.ts) check imports. Re-exports,
side effects, type-only imports and literal dynamic imports follow the same
rules. Move common types into a shared file. Native sources require literal
module paths and reject `import.meta.glob`. For ordinary files, dynamically
constructed imports can only be checked when Vite resolves them. These checks cover project source and
build outputs. They are not a sandbox for third-party packages.

## Supported templates

The subset includes static HTML, escaped interpolation and `v-text`, named attributes,
boolean bindings, conditional branches, loops over arrays and literal objects,
and imported child components with explicit props. Expressions support typed
field access, length, boolean logic, strict comparisons and optional string
fallbacks. Vue handles browser events. Arbitrary methods and dynamic attribute
names fail generation. Direct SVG bindings preserve names such as `:viewBox`
and `:gradientUnits`. Root fallthrough and object bindings use Vue's merged
attribute rules. Use `class` or `:class`. Shared templates reject `className`.

**Use `v-html` only with trusted markup.** Both renderers insert the string
verbatim without sanitizing it. Keep service responses and user input in
escaped interpolation or `v-text`. A native element can have one plain
`v-html` binding to a string or optional string, with no children, `v-text`
or `v-model`. A missing optional string renders empty content.

## Forms, loops and styling

- Bind native inputs, textareas and selects to a simple field path with
  `v-model`. Use a writable ref for interactive state. The [Go runtime](../../packages/runtime/go/ssr/forms.go)
  renders initial values, checked flags and selected options. Vue handles edits
  and the `.trim`, `.number` and `.lazy` modifiers after hydration. Component
  models, file inputs and object-valued choices are outside this subset.
- A textarea can also take a `:value` binding or a typed `v-bind` record.
  Go writes the escaped initial value between the tags. A missing record
  key keeps the fallback text and an explicit empty string clears it.
- Use a boolean for one checkbox or a scalar array for a checkbox group or
  multiple select. Explicitly type an empty selection such as `ref<string[]>([])`.
  Radio buttons and options compare scalar values using Vue's string conversion,
  so a numeric model can select an option with a matching string value.
- Arrays support `v-for="(book, i) in books"` and shallow field aliases such as
  `v-for="({ title: name }, i) in books"`. Indices start at zero. The three
  aliases in `v-for="(value, key, i) in { first: a, second: b }"` require a
  literal object with unique identifier keys and one scalar value type.
  Go maps and decoded records do not guarantee the original JS key order.
- A nonnegative integer literal in `v-for="(n, i) in 3"` gives values 1–3
  and indices 0–2. Dynamic numeric bounds are unsupported.
- Vue handles `v-once` and `v-memo="[name, other]"` in the browser. The initial
  render supports plain cache hints with a list of binding names.
- Vue lowers `Transition`, `KeepAlive` and `TransitionGroup` with a static
  tag or fragment to their initial markup. Slots inside transitions use
  Vue's inner markers. Dynamic group tags remain unsupported.
- `v-show` accepts a condition and merges `display:none` into the existing style
  when hidden. The browser keeps the element in the DOM.
- Use `<style scoped>` and `:slotted(...)` as in [ReadingCard.go.vue](../../samples/playground/src/components/ReadingCard.go.vue).
  Vite builds the stylesheet. The native compiler uses the same production
  hash of the project-relative filename and full SFC source. Register paths
  relative to the Vite root and regenerate Go after CSS edits. Custom scope ID
  generators are unsupported. Shared SFCs forbid CSS `v-bind()`. Use
  `:style="{ '--accent': accent }"` and `color: var(--accent)` instead.

## Composing components

- Select an imported component with `<component :is="showPerformance ? PerformanceNote : ScenarioNote" />`.
  A `const` or `computed(() => props.showPerformance ? PerformanceNote : ScenarioNote)`
  can also name the choice. The compiler checks both branches and emits Go
  calls for each. Inline conditions also accept `null` and a small set of
  literal native tags such as `button` and `section` in unscoped SFCs.
  Arbitrary strings, runtime registries and prebuilt VNodes are unsupported.
- `<Teleport to="#comparison-status">` leaves markers in the main page and
  writes ordered fragments into `out.Teleports()`. Disabled Teleports render
  inline and still need target anchors. Provide a dedicated container outside
  `#app` in the HTML shell for each allowed selector. The dashboard rejects
  unknown destinations before sending the page.

- [ReadingCard.go.vue](../../samples/playground/src/components/ReadingCard.go.vue) renders the default slot
  and two named slots. [index.go.vue](../../samples/playground/src/pages/%5Bshelf%5D/index.go.vue) supplies the list,
  heading and filter button. Slot expressions use the parent's bindings. Use
  `<template #actions v-if="enabled">` to conditionally provide a slot or
  `v-if="$slots.actions"` to check its presence. An unscoped outlet may select
  a declared slot with a string expression in `:name`.
- Pass data from a child with `<slot name="row" :asset="asset" :index="i"/>`.
  The parent can read `#row="props"` or destructure `#row="{ asset: item, index }"`.
  The [compiler](../../packages/compiler-vue/src/slots.ts) infers a typed Go callback
  per scoped slot. `<slot v-bind="record" />` also works for a known record.
  `<template v-for="item in items" #[item.symbol]="{ amount }">` can provide
  a callback for each symbol to `<slot :name="item.symbol" :amount="amount" />`.
  Computed names require one common field order and type signature. Keep
  dynamic scoped outlets separate from static outlets. Nested patterns,
  defaults and rest are unsupported.
  A string array can test selection with `selected.includes(item.symbol)` using
  the one-argument form.
- The [slot runtime](../../packages/runtime/go/ssr/slots.go) preserves Vue's fragment comments. Missing
  slots and comment-only branches select fallback content. A standalone
  interpolation that produces an empty string still supplies content.
- Use `import.meta.env.SSR` for target-specific logic in shared code.
  Go and Vite SSR evaluate it as `true`. Vite browser builds use `false`.
  You are responsible for keeping the initial HTML consistent across targets.
  If a branch changes visible content, defer the browser update to a mounted hook
  to avoid a hydration mismatch.
- Import application assets through Vite or use relative template paths such
  as `<img src="./logo.svg">`. Use `import hero from './hero.webp?preload'`
  to preload an external file on pages that render the component. Inline
  assets need no extra request.
- Undeclared attributes fall through to a single root element or component.
  Multiple roots receive no automatic attributes. Use
  `defineOptions({ inheritAttrs: false })` with `v-bind="$attrs"` to choose
  a different target. When a child declares a matching string, number or
  Boolean prop, it receives the typed value. A bare Boolean prop such as
  `<Child disabled />` means true. Declare required props on the wrapper
  and bind them explicitly on the child. Do the same for records, arrays
  or incompatible prop types across outlets.
  Typed records also support [object binding](../compiler/typescript.md#object-array-and-prop-spread).
- The [attribute runtime](../../packages/runtime/go/ssr/attrs.go) keeps source order. Later attributes
  override earlier ones, classes combine and later style properties win on
  matching keys. Templates accept class strings, boolean maps and nested arrays,
  plus style strings, arrays and literal objects with string or numeric values.
  Use unique keys within each class or style object. The compiler rejects
  duplicate keys and the special object literal key `__proto__`.
  CSS custom properties keep their case. These forms apply to template bindings.
  General object and array expressions in shared TypeScript remain limited.

## Lazy computed values and immediate watchers

Go creates a [memoized getter](../../packages/runtime/go/ssr/values.go) for each `computed`. The first
read evaluates the expression. Later reads in that component render reuse the
result, including zero, false or nil. A hidden `v-if` branch incurs no calculation
if nothing else reads the value. Vue handles reactivity in the browser.

Use an immediate watcher when a client ref needs an initial value during SSR
and must update whenever the source changes.

```ts
import { ref, watch } from 'vue'

const source = ref(0)
const next = ref<number>()
watch(source, value => {
  next.value = value + 1
}, { immediate: true })
```

Go evaluates the source once and performs the initial assignment at the
watch call. Browser setup repeats that initialization on hydration and Vue
keeps watching. Use deterministic inputs on both sides.

- Use a ref, computed ref or synchronous zero-argument arrow getter as the source.
- The synchronous arrow callback takes zero or one parameter and assigns a
  single ref's `.value`. Declare it with `ref<T>()` or
  `ref<T | undefined>(undefined)`. Initialize it before other expressions
  reference it. It keeps its optional type, so guard later reads as needed.
- Only `{ immediate: true }` is accepted. Multiple writes, arbitrary side
  effects, previous values, cleanup callbacks and async watchers are unsupported.
