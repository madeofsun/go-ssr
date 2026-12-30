# Iteration 2 plan

[Roadmap](../ROADMAP.md) · [Platform checklist](#platform-checklist) · [Dashboard](#dashboard-migration) · [Acceptance criteria](#acceptance-criteria) · [Deferred work](#deferred-work)

The six platform milestones and the dashboard migration are complete.
Checked items record the agreed behavior. The acceptance criteria cover
the edge cases found during review. Only the items under
[Planned for later](#planned-for-later) are committed follow-ups.

## Platform checklist

### Project and server integration

- [x] **Remove the bundled starter**. Stop shipping `packages/platform-vue/starter/` with the platform package.
  - Remove the `go-ssr init` command that copied the starter.
  - Use the [standalone consumer fixture](../tests/consumer/fixture) to test packaged installs.
- [x] **Make `addTemplate()` available only in module setup**. Remove it from the project configuration’s `setup()` context. Keep the existing module API and move the template example into a module.
- [x] **Standardize HTTP routes**.
  - Serve JavaScript, CSS and imported assets under `/__static/`.
  - Serve navigation data under `/__data/`.
  - Reserve `public/` for standalone files that require fixed URLs. Register an exact route for each such file, preserving its path from the site root, so `public/robots.txt` maps to `/robots.txt`. Remove the `public/assets/` convention. Import application assets through Vite.
  - Use `/` as the SSR catch-all for every request left unmatched by the host’s routes, the framework routes and individual public files.
- [x] **Rename project configuration fields**.
  - Rename `extensions` to `modules` for registrations created with `defineModule()`.
  - Use `sharedSources` for the list of shared TypeScript files compiled to Go.

### Runtime plugins

- [x] **Expose plugin-provided values through `$injections`**.
  - Use `$injections.currency` in component setup and templates without importing or calling `usePluginServices()`.
  - Rename `ctx.services` to `ctx.injections` in plugin setup. Both APIs use the same flat keys from `provide`.
  - Keep the provider replaceable per Vue app or SSR request and preserve generated service types.
- [x] **Lift the scalar-only restriction on injections in native SSR**.
  - Support typed objects, nested fields and callable injections in shared components, including `$injections.user.name` and `$injections.formatPrice(100)`.
  - Cover shared composables too. Verify that a shared composable can read an injection and return its result to a component.
  - Test direct access, destructuring and composable calls against both Go SSR and Vue, including isolation across concurrent requests.
- [x] **Remove numeric prefix sorting for runtime plugins**. Use alphabetical filename order among plugins whose `dependsOn` dependencies have finished.
  - Treat digits as ordinary characters. Verify in Go and JavaScript that `10-theme` sorts before `2-auth` unless `10-theme` depends on `2-auth`.
- [x] **Revisit parallel plugin setup**. Prefer Nuxt’s scheduling model so a parallel plugin can run while the next independent plugin starts.
  - If `profile` depends on `auth`, let it start as soon as `auth` finishes, even while an unrelated parallel plugin is still running. Test this in Go and JavaScript.
  - Declare provider dependencies through `dependsOn`. The consumer test’s `session` plugin reads `copy` from `02-summary` and declares this dependency.
  - Permit reads from settled providers and document when to declare dependencies.

### Shared TypeScript and data access

- [x] **Support destructuring in the shared TypeScript subset**.
  - Support object and array patterns, including nested bindings, aliases, defaults, rest, skipped array elements and computed keys, in declarations, parameters and assignments.
  - Share the same rules across ordinary values, composable results, `useQuery()`, `storeToRefs()` and `$injections`. Keep validation of which fields an API exposes separate from how those fields are destructured.
  - Compare Go output with Vue for nested patterns and destructured refs. Verify that the source expression runs once and defaults apply only to `undefined`, including when the value can be `null`.
- [x] **Match Vue SSR timing for `useQuery()` in Go**. Return the current query refs immediately so component setup can continue. Wait for enabled queries to settle before rendering the component’s HTML.
  - Allow independent queries in the same setup to run concurrently. Keep `await useSuspenseQuery()` as the explicit way to wait during setup.
  - Add a regression test with an empty cache and a successful query. Capture `const initial = status.value` during setup and render `{{ initial }} / {{ status }}`. Check `pending / success` on a cold read, `success / success` on a warm read and `pending / error` on failure. Hydration replays only the cold setup snapshot and reuses the settled query result.
- [x] **Remove browser event checks from mutations**.
  - Keep `defineQuery` and `defineMutation` separate. Allow shared declarations and generated Go paths and types, but prevent mutation execution in both Go and Node SSR.
  - Use `mutateAsync(payload)` in the browser. Remove trusted event checks, click and form tracking, and the one-mutation-per-action limit.
  - Update the dashboard, docs and tests. Verify that autosave, writes after an async confirmation and multiple writes per interaction work in the browser, and that SSR sends no mutations.
- [x] **Make credential handling pluggable**. The core should never forward credentials automatically.
  - Let an application or plugin supply a strategy that decides which requests receive credentials and how to attach them. Keep browser configuration scoped to the app and SSR credentials scoped to the request.
  - Move the dashboard’s same-origin policy out of the core runtime. Replace `allowSameOriginCredentials()` with a strategy supplied by the dashboard plugin.
  - Verify that requests omit credentials by default and that opting in for one endpoint, app or SSR request leaves others unaffected.

### Pages, head management and recovery

- [x] **Expose separate `<Page>` and `<Layout>` components**. Use `<Layout><Page /></Layout>` in the app template.
  - Let `<Layout>` select the layout from route metadata and keep it mounted across pages that share it. Let `<Page>` render the matched page and manage page keys, Suspense and KeepAlive.
  - Teach the Go compiler to recognize both components explicitly. Remove the Vite rewrite of `RouterView` imports and preserve Vue Router’s own behavior for `<RouterView>`.
  - Update the samples and routing guide. Verify nested pages and layout selection across Go SSR and Vue, then check layout persistence and page caching during browser navigation.
- [x] **Use a default layout when available**. When a page omits `meta.layout`, have `<Layout>` use `src/layouts/default.go.vue` if present. Otherwise render its slot directly.
  - An explicit layout name selects that layout. Setting `meta.layout` to `false` skips the layout entirely.
  - Verify the same behavior in Go SSR, Vue hydration and browser navigation. Check that the default layout stays mounted between pages that share it.
- [x] **Adopt Unhead for document head management**. Replace the custom JavaScript runtime with `@unhead/vue` in the browser and Vue reference SSR. Import its composables directly in shared components.
  - Compile supported calls to a native implementation in `go-forks/unhead`. Prioritize `useHead()`, `useSeoMeta()`, `useHeadSafe()`, reactive inputs, title templates, standard head elements and HTML and body attributes.
  - Let the platform provide app-wide defaults and coordinate head updates with `<Page>` and Suspense. Keep the current head while the next page loads and resume updates on completion or error.
  - Compare native SSR with Unhead for tag ordering and deduplication, including repeated Open Graph images and async siblings that finish out of order. Verify hydration reuses existing tags and navigation updates only changed entries.
- [x] **Match Nuxt’s application error fields**. Use `status` for the HTTP code, optional `statusText` for its short description and `message` for the application error shown to the user.
  - Migrate `createError()`, the compiler, Go and Vue runtimes, hydration data, error pages and boundary fallbacks from `statusCode` and `statusMessage`. Read `error.message` in the UI.
  - Verify that `createError({ status: 403, statusText: 'Forbidden', message: 'You cannot edit this document.' })` preserves both strings across SSR and hydration. Keep unexpected server errors generic and private details out of the browser.
- [x] **Preserve error causes in the browser and join messages on the server**.
  - For errors created in the browser, preserve the original `cause` object and its chain through `createError()`, boundary fallbacks and `@error` handlers. Keep the outer `message` unchanged.
  - On the server, join messages from the outer error through its causes into one `message`. Keep the full chain in server reports. Include only public messages in HTML, hydration data and client responses, and omit the `cause` object.
  - Test that browser handlers receive the original cause by identity and that Go and Vue SSR produce the same public message for nested errors with a private cause.
- [x] **Match Nuxt’s `<ErrorBoundary>` recovery API**. Rename `#fallback` to `#error` and `retry` to `clearBoundaryError`. Calling `clearBoundaryError()` clears only this boundary’s error and remounts its default slot.
  - Keep SSR recovery enabled by default. A caught child error renders the `#error` slot and preserves the page’s HTTP status. By default, the browser hydrates that slot and waits for manual recovery.
  - Add the boolean `retryOnClient` prop (default `false`). With `<ErrorBoundary retry-on-client>`, retry the default slot once after mounting if the server caught an error. If that attempt fails, show `#error` with the client error and allow manual recovery. Never automatically retry a client-side failure.
  - Update the compiler, runtime, samples and docs. Test manual recovery, successful and failed automatic retries, and preservation of sibling state.
- [x] **Support `@error` reporting on `<ErrorBoundary>`**. Allow `<ErrorBoundary @error="reportError">` to pass the caught error to a handler.
  - Report each failure once where it occurs. Go passes the original error to `HandlerOptions.OnBoundaryError`. Verify that hydration does not repeat an SSR report and that a failed browser retry emits a new event.

### Navigation loaders

- [x] **Align navigation loaders with Vue Router**.
  - Support `defineColadaLoader()` from `vue-router/experimental/pinia-colada`. Reuse the same query options as `useQuery()` and keep cache operations internal. Existing `defineLoader()` hooks can coordinate several cache operations.
  - Require navigation loaders to populate the Colada query cache. Expose reactive data, loading and error state from that cache through the loader composable. Omit `defineBasicLoader()` and arbitrary loader return values.
  - Allow multiple named loader exports per file and multiple loaders per route. Support explicit registration through `meta.loaders: [useProduct, useReviews]` and automatic discovery of loaders exported by lazy-loaded pages. Run a loader registered both ways only once.
  - Support dependent reads through Vue Router’s nested loader pattern. Let a loader await another loader’s result without manually accessing the cache.
  - Support `reroute(destination)` for redirects and `reroute(false)` for cancellation. Discard results from the interrupted navigation.
  - Keep all navigation loaders blocking. Wait for every selected loader to finish before confirming navigation. Omit the `lazy` option.
  - Support `server: false` to skip a loader during SSR. During hydration, keep its refs empty until the component mounts. On later navigations, wait for the browser result before setup.
  - Preserve native Go execution, route dependency tracking, batching, cancellation and error handling. Verify that shared queries run once per SSR request, hydration reuses the result and navigation batches only affected loaders.
- [x] **Remove `app.refreshLoader()` and `app.refreshRoute()`**. Use Colada’s `invalidateQueries()` after mutations and `refetch()` for manual reads. Keep automatic dependency tracking and batched Go requests during navigation.
  - Remove the dedicated loader refresh logic and update the roadmap, routing guide and tests. Verify that invalidating a query leaves unrelated loaders untouched.
- [x] **Cancel superseded navigation loaders before guards**. Keep the `router.push()` and `router.replace()` wrappers until the native lifecycle passes the [cancellation tests](#navigation-cancellation).
- [x] **Rename the navigation request header from `X-Go-SSR-Loaders` to `x-route-loaders`**. Update the browser client, Go handler and platform, consumer and dashboard tests. Keep the JSON array of loader names and existing selection validation.

### Browser delivery

- [x] **Use Vite’s asset API for all application assets**. Remove support for `public/assets/` and the compiler diagnostic that directs users there. Support imported images, fonts and other assets, including relative Vue template references and CSS URLs that Vite turns into imports.
  - Use the same Vite-resolved URL in Go SSR and the browser, including development URLs, fingerprinted production files under `/__static/` and inline data URLs. Check that hydration keeps the original URL.
  - **Preload syntax** — `import hero from './hero.webp?preload'`. Record the hint against the importing component and strip the marker before Vite resolves the URL. Emit one matching preload link per asset for the rendered page. Skip inlined assets and leave unmarked imports alone.
- [x] **Restrict `defineAsyncComponent()` to the default slot of `<ClientOnly>` in shared components**. Apply the same rule to `.vue` and `.go.vue` targets. Reject any use outside that slot with a compiler error and remove the silent rewrite to a static import.
  - Leave lazy hydration unsupported for now.
  - Test that an async component used in shared markup or a server-rendered fallback fails compilation, including when it also appears inside `<ClientOnly>`. Verify that a client-only widget still loads on demand.

## Dashboard migration

- [x] Update the dashboard to use `modules`, `sharedSources`,
  `<Layout><Page /></Layout>`, typed injections and the boundary recovery API.
- [x] Share one `defineColadaLoader` definition across the four pages.
  Changes to page or range request the portfolio. Changes to filters and
  balance visibility reuse the active entry.
- [x] Move the private-account credential policy into the dashboard plugin,
  use payload-only watchlist mutations and update the host routes, generated
  Go code, sample guide and tests.
- [x] Delay the refresh indicator to avoid flicker. Cover fast responses and
  interrupted refreshes with regression tests.

## Compiler design

Integrations should reuse the shared compiler's TypeScript support. Introduce
a restriction only when a specific safety, concurrency or runtime constraint
prevents the same behavior as a direct call. Cover new compiler capabilities
with equivalent direct and injected calls.

Prefer public upstream utilities when the compiler knows enough to apply
them at build time. Keep request data, component selection and merging
across live components in Go. Never execute application code during this
step. Test the generated output against the same version of the upstream
library with different request values. Use this approach for other
integrations when the split preserves runtime behavior.

## Acceptance criteria

### Object rest in shared TypeScript

- [x] Let components and helpers use the object created by `...rest` when the remaining fields are known at compile time.

A wrapper component often consumes one prop and forwards the others. Go SSR
can read `attrs.id` and forward `attrs` with `v-bind` in this example.

```vue
<script setup lang="ts">
const { label, ...attrs } = defineProps<{
  label: string
  title: string
  id: string
}>()
</script>

<template>
  <button v-bind="attrs">{{ label }}</button>
</template>
```

- Forward `attrs` to an HTML element or child component with `v-bind`.
- Pass `attrs` to a typed helper that expects the remaining fields.
- Preserve the types of `id` and `title` and exclude `label` from `attrs`.
- Verify that Go SSR and Vue render the same button and that hydration preserves its attributes.

### Safe local reassignment in shared TypeScript

- [x] Support reassignment of existing local variables whenever the compiler can establish that the operation is safe. This includes ordinary assignments and object and array destructuring.

Rebinding a local variable leaves the object it previously referenced
unchanged. For example, `[first, second] = [second, first]` can safely swap
two local values even when other code reads the same objects.

- Allow reassignment of initialized `let` bindings in shared helpers and component setup.
- Evaluate the right-hand side once and preserve JavaScript assignment order, including swaps and defaults that read an earlier binding.
- Distinguish rebinding a local from writing through an alias. Check whether a concurrent task can observe or modify the same binding.
- Keep assignment to object properties prohibited in shared TypeScript, including destructuring targets such as `({ name: user.name } = response)`. Another rendering task may share the same object.
- Test isolated assignments, safe sequential captures and conflicting concurrent access. Explain the specific conflict when rejecting an unsafe write.

### Navigation cancellation

- [x] Keep the `router.push()` and `router.replace()` wrappers for now and close the remaining gaps in loader cancellation.

Vue Router 5.7.6 runs Colada loaders through `DataLoaderPlugin` and
cancels the previous loader in `beforeEach()`. Duplicate
navigations skip this hook, and an asynchronous leave guard can delay it.
During that window, an old loader can still redirect the user.

- Cancelling a Go navigation request must prevent the corresponding browser query from starting.
- A superseded client-only loader must not redirect the user, publish stale data or surface a late error, even if it ignores cancellation.
- Add regression tests using `DataLoaderPlugin` and `defineColadaLoader()`. Cover duplicate navigation, `push()` and `replace()` waiting on a leave guard, and Back and Forward navigation.
- Prepare a minimal reproduction for Vue Router and pursue an upstream fix. Remove the wrappers once the same cancellation tests pass using the native lifecycle alone.

#### Upstream follow-up

On a router upgrade, run the [standalone reproduction](../packages/platform-vue/tests/fixtures/router-cancellation.mjs)
with `node packages/platform-vue/tests/fixtures/router-cancellation.mjs` to
reproduce the late redirect with Vue Router alone. In 5.7.6 it lands on
`/late` after a duplicate navigation to `/`. The upstream lifecycle needs
to invalidate pending loaders as soon as the router accepts a new target,
before duplicate checks or leave guards. Ignore a superseded loader's
navigation result even if the loader does not observe its signal. Keep the
local wrappers until the [cancellation suite](../packages/platform-vue/tests/navigation-cancellation.test.mjs) passes without them.

### Native Unhead compatibility

Compare Go SSR with Vue SSR using the same inputs and the installed Unhead
version. Prioritize cases where the compiler accepts an input and Go silently
emits different HTML.

- [x] Use Unhead's key resolution when compiling SEO keys. Verify that `ogSiteName` produces `property="og:site_name"` and `articlePublishedTime` produces `property="article:published_time"`.
- [x] Support explicit Open Graph image objects and arrays with dimensions and alt text, and literal `robots` directives. Use a string getter for request-dependent directives.
- [x] Fix `useHead()` capturing a pending query's fallback in Go SSR. Evaluate inline query reads after prefetch, matching the getter generated for Vue. Keep ordinary setup snapshots unchanged.
- [x] Support function and string title templates in `useHead()` and `useSeoMeta()`. Apply the template to an explicit page title or the HTML shell default when the page omits it. Check both cases through hydration. Keep `titleTemplate` out of the generated meta tags.
- [x] Support standard link and meta attributes, including `hreflang`, `as`, `type`, `crossorigin`, `media` and `charset`.
- [x] Render `script` (including JSON-LD), `style`, `noscript` and `base` with the appropriate escaping and serialization for each element.
- [x] Match Unhead's deduplication and ordering rules, including `key`, `tagPriority`, repeated `theme-color` tags, grouped Open Graph images and async siblings.
- [x] Match `useHeadSafe()` filtering exactly. Compare allowed and removed tags, links and attributes against Unhead, including icon links and document IDs.

#### Query-backed head entries

```ts
const { data: article } = useQuery(articleQuery(slug))
useHead({ title: article.value?.title ?? 'Articles' })
```

On a cold request, Go evaluates inline reads after prefetch.
The initial HTML should contain the fetched title and metadata when available.
Keep the fallback if the query fails or returns no title. Verify the same
behavior with an explicit getter and after an awaited API call in async setup.
Check hydration and navigation on a reused page without requiring client-only
code or blocking ordinary `useQuery()` setup.

#### Implementation notes

The compiler uses Unhead's `unpackMeta()` and `resolveTags()` to expand, order
and deduplicate metadata within a single `useSeoMeta()` call. It supplies
references to the expressions that Go will evaluate for each request.
The compiler uses Unhead to normalize head tags, calculate priorities and
filter safe entries. Go merges live entries in component order and applies
the final title template. Parity checks cover the cases listed above.

The [parity test](../packages/platform-vue/tests/head.test.mjs) compares three requests through one compiled component with
Vue SSR. The [consumer test](../tests/consumer/install.test.mjs) checks metadata from a Colada query in the initial
HTML, after hydration, during navigation and on failure.

Keep the initial head declarative in shared setup. For browser-only changes,
create the entry while Vue's setup context is available and use its handle
from a browser handler. An entry referenced only by `$clientOnly` handlers
is omitted from SSR, so it cannot supply the initial page metadata.

### Callable injections

- [x] Use the [TypeScript checker](platform/plugin-runtime.md#setup-order-and-services) to infer plugin function signatures, including imported functions, aliases, nested methods and inferred returns. Share native signature resolution with package integrations.
- [x] Verify scalar arrays and values that can be `undefined` in generated Go. Test template-only calls, shared helpers and an installed app through hydration.
- [x] Close the remaining gaps between direct calls and injections. Start with record arguments and results, including nullable records. Verify that generated types and the paired Go provider agree on the same representation.
- [x] Accept arrays of records as injected values, arguments and results, including async providers. Check typed helpers, nested records, omitted and empty arrays, incompatible providers and browser hydration.
- [x] Support [recursive records](compiler/typescript.md#recursive-records) in shared modules, Vue setup and paired injections. Verify trees, optional and nullable links, mutually recursive declarations, provider validation and hydration. Preserve the same recursive record type when one provider consumes another provider’s result. Reject cyclic data during provider conversion.
- [x] Check optional and default parameters and asynchronous calls against shared functions as the compiler supports them. Preserve omitted arguments, cancellation and request isolation.

Replacing `formatPrice(price)` with `$injections.formatPrice(price)` should
preserve the accepted inputs, result and rendering behavior. Exercise the
same calls in setup, templates and shared helpers. If the Go provider cannot
honor the signature, identify the incompatible type at the call site.

## Deferred work

See the [Vue Router follow-up](#upstream-follow-up) for the conditions
for removing the accepted cancellation wrappers.

### Planned for later

- **Function overloads.** Support overloaded functions in shared TypeScript
  and `$injections`. Use the TypeScript checker to select the signature at
  each call site. Decide how to pair the selected signatures with Go
  providers and test that direct and injected calls agree.
- **Generic functions.** Support calls such as `identity<T>(value: T): T`
  in shared code and injections. Resolve the concrete input and output types
  for each call and check the matching Go provider. Today each shared or
  injected function needs a single non-generic signature.
- **Linked-route asset prefetch.** Fetch assets when a standard `RouterLink`
  or a custom link enters the viewport or receives user interaction. Decide
  which trigger to enable by default. Keep data prefetch an explicit Colada
  choice. [Current-route preloading](vue/routing.md#route-delivery) already works.

### Revisit when there is a concrete benefit

- **Cyclic values during hydration.** [Recursive records](compiler/typescript.md#recursive-records)
  work today, but provider conversion rejects cycles and plain JSON cannot
  preserve references. Evaluate a Go encoder compatible with a pinned
  version of [devalue](https://github.com/sveltejs/devalue) and use
  `devalue.parse` in the browser. Verify that conversion and hydration
  preserve both a child's link back to its parent and the identity of a
  shared child reached through two paths.
- **Browser bundle size.** Measure apps that leave Vue Router, Pinia or
  Pinia Colada unused. Consider omitting unused libraries if the savings
  justify the build complexity. Keep Vue Router for routing, Pinia for
  state and Colada for queries and mutations. The platform keeps
  `useSuspenseQuery()`. A separate Colada module and support for swapping
  these libraries are outside the plan.
- **Runtime keys with object rest.** In
  `const { [key]: selected, ...remaining } = options`, the fields left in
  `remaining` depend on the runtime key. Revisit when an app needs this
  pattern. [Static object rest](#object-rest-in-shared-typescript)
  already works.
- **Lazy hydration.** Leave lazy hydration unsupported for now.
- **Imperative head management.** Keep Unhead entry updates and disposal
  in browser code. Use declarative [head entries](#native-unhead-compatibility)
  for SSR, including entries backed by async queries.
- **Component error hooks.** Use [ErrorBoundary](vue/async-setup.md#component-error-capture)
  for shared recovery. Revisit direct `onErrorCaptured()` support if a use
  case needs more control.

### Other roadmap deferrals

The [platform roadmap](../ROADMAP.md#deferred-and-excluded-work) also defers
the following work.

- **Hosting and configuration.** Page caching, route rules, deployment
  options, runtime configuration and environment variables.
- **Modules.** Layers, explicit resource overrides, compatibility checks,
  automatic registration, dependency option overrides, custom compiler
  transformations and direct Go source generation by modules.
- **Plugins.** Lifecycle hooks and centralized error reporting, including
  `app:error`. Revisit `useState`, a higher-level hydration helper and
  single-flight mutations only with a concrete need.
- **Routing.** Inline middleware with route-specific types. Named and global
  middleware currently receive generic parameter maps.

The [roadmap backlog](../ROADMAP.md#backlog) also marks server prefetch hooks,
host service client integration, upstream request deduplication and explicit
locale and time zone formatting for later review.
