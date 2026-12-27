# Vuetify

[go-ssr](../../README.md) / [Documentation](../README.md) / [Vue](../README.md#vue)

The [dashboard example](../samples/dashboard.md) uses native renderers for a subset of
Vuetify components. Put other widgets inside [`<ClientOnly>`](client-only.md#client-only-components).

## Native Vuetify subset

Use explicit named imports from `vuetify/components` in an unscoped `.go.vue`
file. The dashboard registers its [Vuetify contract](../../samples/dashboard/platform/vuetify-integration.ts)
through the [compiler integration API](../compiler/integrations.md). The same module
registers the stylesheet, injects the theme into Vite’s HTML and generates the
Vue installation helper. Both builds use the [project configuration](../../samples/dashboard/platform/project.ts).
The [Go renderers](../../go-forks/vuetify/render.go) support the default light,
left-to-right theme of [Vuetify 4.4.1](https://github.com/vuetifyjs/vuetify/tree/v4.4.1/packages/vuetify/src/components).
Use a default slot, an optional `class`, and an HTML wrapper for inherited attributes.

| Component | Supported settings |
| --- | --- |
| `VBtn` | Explicit `variant="text"` or `variant="flat"`, optional `aria-label` and browser `@click` |
| `VCard`, `VChip` | Explicit `variant="flat"` |
| `VAvatar`, `VTable` | Default settings |

Unsupported Vuetify imports, variants, props and named slots fail compilation.
Keep other components such as `VDialog` in the browser layer. Run
`npm run test:dashboard` after changing the template, renderer or Vuetify version.
It compares Go HTML with real Vue and Vuetify SSR in Node and checks hydration,
navigation and interactions in Chromium. The full `npm test` includes these checks.
See the [integration trial](../../ROADMAP.md#dashboard-integration-trial) for tested
scenarios and remaining gaps. To run the same suite with other Playwright
engines, install the matching browsers once and choose the engine per run.

```sh
npx playwright install firefox webkit
DASHBOARD_BROWSER=firefox npm run test:dashboard
DASHBOARD_BROWSER=webkit npm run test:dashboard
```
