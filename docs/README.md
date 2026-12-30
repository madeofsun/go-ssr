# go-ssr documentation

[Back to go-ssr](../README.md)

go-ssr compiles frontend code into native Go renderers. [Vue](vue/README.md)
is the first supported frontend library. The [roadmap](../ROADMAP.md#frontend-libraries)
covers plans to support other libraries.

Start with [the integration guide](platform/integration.md) to render a Vue app in Go.
To try the toolkit in a working project, [run a sample](samples/running.md).

## Platform

- [Set up go-ssr](platform/integration.md) · [Generate Go](platform/integration.md#generate-go) · [Configure Vite](platform/integration.md#configure-vite)
- [How it works](platform/architecture.md) · [From request to hydration](platform/architecture.md#from-request-to-hydration) · [Generated files](platform/architecture.md#generated-files)
- [Runtime plugins and hydration](platform/plugin-runtime.md)
- [Embedded browser assets](platform/integration.md#embedded-browser-assets) · [License notices](platform/integration.md#license)

## Vue

[Why Vue and how its templates compile](vue/README.md)

- [Components and templates](vue/components.md) · [Browser-only code](vue/client-only.md) · [Async setup](vue/async-setup.md)
- [Vue Router](vue/routing.md) · [Pinia](vue/pinia.md) · [Vuetify](vue/vuetify.md) · [Compatibility matrix](../tests/vue-ssr.md)

## Data

- [Navigation loaders](vue/routing.md#navigation-loaders) coordinate matched page queries in one Go request.
- [Browser mutations](data/queries.md#browser-mutations) submit typed writes from explicit user actions.
- [Shared Pinia Colada queries](data/queries.md#shared-pinia-colada-queries) cover prefetching, hydration and refreshes.
- [Typed HTTP queries](data/queries.md) explain how the Go server and Vue client share an API contract.
- [Async loaders](data/loaders.md) cover [parallel requests](data/loaders.md#parallel-loaders), [deadlines](data/loaders.md#deadlines-and-delays) and [error recovery](data/loaders.md#recovering-from-loader-errors).

## Compiler

- [Compiler APIs](compiler/api.md) · [Compiler integrations](compiler/integrations.md) · [Export a Vue component](compiler/api.md#export-a-vue-component) · [Verify HTML parity](compiler/api.md#what-must-match)
- [Shared TypeScript](compiler/typescript.md) · [Missing fields and null](compiler/typescript.md#missing-fields-and-null) · [Control-flow narrowing](compiler/typescript.md#control-flow-narrowing) · [Formatting](compiler/typescript.md#deterministic-formatting)

## Performance

- [Dashboard benchmark](performance/dashboard.md#dashboard-results) compares Go and Node throughput and latency across four routes.
- [Benchmark guide](performance/benchmarks.md) isolates [HTTP](performance/benchmarks.md#http-requests-per-second), [data loading](performance/benchmarks.md#sequential-and-parallel-data-loading) and [rendering](performance/benchmarks.md#rendering-only).

## Samples

- [Run the demos](samples/running.md) · [Workspace commands](samples/running.md#sample-commands) · [Development server logs](samples/running.md#development-servers)
- [Playground](../samples/playground) is a reading list. Compare a [Vue component](../samples/playground/src/components/BookRow.go.vue) with [its generated Go](../samples/playground/.go-ssr/go/components/BookRow.vue.go), then [run the previews](samples/running.md#tests-and-production-preview).
- [Dashboard](samples/dashboard.md) is a portfolio demo. Follow the [Overview page](../samples/dashboard/src/pages/index.go.vue) through the [Pinia store](../samples/dashboard/src/stores/portfolio.go.ts) to the [parallel data loader](../samples/dashboard/src/core/portfolio.go.ts).

[Project roadmap](../ROADMAP.md) · [Iteration 2 plan](itertation-2.plan.md) · [Deferred work](itertation-2.plan.md#deferred-work)
