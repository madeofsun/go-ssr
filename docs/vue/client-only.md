# Browser-only code

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

Use `$clientOnly` for event handlers in a [shared component](components.md).
Choose [`<ClientOnly>`](#client-only-components) when a whole subtree depends on
browser APIs or a library that cannot run during server rendering.

## Browser handlers in shared components

Declare a browser handler with `const increment = $clientOnly(() => { ... })`
in `*.go.ts` or `<script setup>` in `*.go.vue`. This compile-time macro needs
no import. Vite unwraps the callback without running it. The function keeps
its parameter and return types. Go and the Node reference build omit the
entire declaration and its exclusive imports.
Both samples include [the macro declaration](../../packages/runtime/src/macros.ts)
through `@go-ssr/runtime/macros` in `tsconfig.json`.

```vue
<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{ initial: number }>()
const emit = defineEmits<{ change: [value: number] }>()
const count = ref(props.initial)
const doubled = computed(() => count.value * 2)
const history = new Map<number, Date>()

const increment = $clientOnly(() => {
  count.value++
  history.set(count.value, new Date())
  emit('change', count.value)
})
</script>

<template>
  <button @click="increment">{{ count }} sprints · {{ doubled }} min</button>
</template>
```

- **Variables follow their uses.** In this example `count` contributes to
  the HTML, so it stays shared. Only `increment` uses `history`, so its
  initializer runs exclusively in the browser. The same rule applies to
  [dashboard composables](../../samples/dashboard/src/layouts/dashboard.go.vue) and their imports.
  Destructured bindings share one initializer. A shared use of any field
  keeps the whole declaration in SSR.
- **Functions declare their boundary.** Pass one inline arrow or function
  expression to `$clientOnly`. Async callbacks work too. Use a separate
  top-level `const` for each handler, or declare it inside a
  [Pinia Setup Store](pinia.md). Unwrapped functions follow the shared
  rules. The [compiler](../../packages/compiler-vue/src/browser.ts) rejects shared
  access such as `template → total → increment`. It also rejects trailing
  `$` names and standalone `$clientOnly()` calls.
- **Events use plain names.** In shared and client-only Vue components,
  bind `defineEmits` to a separate top-level `const emit` in `<script setup>`.
  Shared components require a type-only declaration. Use
  `@click="emit('clear')"` as in [Comparison.go.vue](../../samples/dashboard/src/components/Comparison.go.vue).
  Vue's `$emit` shorthand remains forbidden.
- Inline event handlers, browser lifecycle callbacks such as `onMounted` and
  the default slot of `ClientOnly` already run in the browser. They need no
  marker. Ordinary `.vue` widgets and `.client.ts` modules use plain TypeScript.
- Browser-only initializers run during setup, before hydration finishes.
  Wait for `onMounted` or an event to change state that affects the initial HTML.
  Keep browser `await` inside an async function. Unused declarations still
  undergo shared validation. Side-effect-only imports remain shared and
  server-only imports are forbidden in browser code.

## Client-only components

Use a [browser handler](#browser-handlers-in-shared-components) in a shared
component when its initial HTML should render on the server. For a component
that only runs after mount, write ordinary Vue in a plain `.vue` file. The
[reading list](../../samples/playground/src/pages/%5Bshelf%5D/index.go.vue) imports
[PrintList.vue](../../samples/playground/src/components/PrintList.vue) this way.

```vue
<script setup lang="ts">
import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
import PrintList from '../../components/PrintList.vue'

defineProps<{ listTitle: string }>()
</script>

<template>
  <ClientOnly>
    <PrintList :list-title="listTitle" />
    <template #fallback>
      <button type="button" disabled>Print list</button>
    </template>
  </ClientOnly>
</template>
```

- In a shared `.go.vue` file, use a relative default import and render the
  plain component as a tag in the default slot of the [runtime wrapper](../../packages/runtime/vue/ClientOnly.go.vue).
  A plain component can have its own plain Vue children, browser libraries and
  reactive state. Use the same [emitter binding](#browser-handlers-in-shared-components)
  as in shared components. Plain components need no registration in `generate.mjs`.
- The [compiler](../../packages/compiler-vue/src/browser.ts) rejects references to that
  component in shared markup, `#fallback`, scripts and event expressions.
  The [Vite plugin](../../packages/compiler-vue/src/vite.ts) also checks the resolved
  imports, including platform entry points.
- Both server builds remove the default slot and its exclusive imports.
  The servers render the fallback or an empty fragment. Vue hydrates that
  output first, then mounts the default slot. A static import still loads
  eagerly in the browser.

## Load a component on demand

In the shared script, pass a relative Vue file to
`defineAsyncComponent(() => import('./Component.vue'))`. Use a `*.go.vue`
file for shared markup. Go calls its native renderer. The reference build
and browser import the component with its parent so its code is available
when Vue starts hydrating. Use a plain `*.vue` file for a browser-only widget
and render its tag inside `ClientOnly`.

```vue
<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'
import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'

const open = ref(false)
const Editor = defineAsyncComponent(() => import('./Editor.vue'))
</script>

<template>
  <button type="button" @click="open = !open">Toggle editor</button>
  <ClientOnly v-if="open">
    <Editor />
    <template #fallback><p role="status">Loading editor…</p></template>
    <template #error><p role="alert">Could not load the editor.</p></template>
  </ClientOnly>
</template>
```

- Put the condition on `ClientOnly` to request the chunk the first time
  the condition becomes true. Vue reuses the loaded component on later mounts.
- Set `when="visible"` on `ClientOnly` to load once the placeholder enters
  the viewport. Give the fallback visible content to size the wrapper
  `div`.
- `#fallback` renders on the server and during loading. If the chunk fails,
  `#error` replaces it when supplied. The fallback stays visible otherwise.
  The widget mounts in the browser once it is ready.
- Use the inline import form in shared scripts. Vue's delayed hydration
  options are outside the shared compiler's supported syntax.

Use the [Vite configuration](../../samples/playground/vite.config.ts) to pass
`boundaries.api.componentIdGenerator` to Vue. This keeps scoped CSS IDs based
on the original file across all three builds.
