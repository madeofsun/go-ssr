# Use go-ssr in your app

[go-ssr](../../README.md) / [Documentation](../README.md) / [Platform](../README.md#platform)

Use the npm packages to build your Vue frontend and generate Go source.
Import the [Go platform](../../packages/platform/go) and [runtime](../../packages/runtime/go)
in your server to render pages and serve the client bundle.

This guide links to the [dashboard example](../../samples/dashboard) for working
entry points. Its portfolio service, extra watch paths and build tags are specific
to that demo.

## Install matching versions

Use Node 26 and Go 1.26 or later. Start with a Go module and an app directory containing `src/App.go.vue`.
For an unpublished build, [pack the workspace locally](#local-packages).

The four npm libraries share a version. The corresponding Go module is
`github.com/madeofsun/go-ssr`. Once the npm packages and Go tag for 0.1.0 are published,
install the matching versions in an application with its own `go.mod`.

```sh
npm install @go-ssr/platform@0.1.0 @go-ssr/runtime@0.1.0 vue@3.5.48 vue-router@5.7.6 pinia@4.1.1
npm install -D vite@8.4.5
go get github.com/madeofsun/go-ssr/packages/platform/go@v0.1.0
```

## Local packages

To pack the libraries locally after installing workspace dependencies, run
`npm run pack:packages` from the workspace root. It writes the archives to `dist/packages/`.
Install all four tarballs together for an unpublished version. For local Go
development, use a `go.work` file or a `replace` directive pointing to this checkout.

## Generate Go

Create `platform/generate.mjs` in your app. List shared TypeScript modules in
`modules`. Omit it if you have none. The generator discovers file-based pages
and middleware, then follows static component imports from `src/App.go.vue`
and every page, including imports inside child components.

```js
import { generate } from '@go-ssr/platform/generate'

await generate({
  root: new URL('../', import.meta.url),
  modules: ['src/core/books.go.ts'],
})
```

For example, in `src/pages/index.go.vue` import a row component in `<script setup lang="ts">`.

```ts
import BookRow from '../components/BookRow.go.vue'
```

Use `<BookRow>` in the template. The generator includes the row automatically.
The optional `components` map still accepts extra entry points by name and path.

Run `node platform/generate.mjs` from the app directory. Pass `--check` to verify
the output without rewriting it.

`@go-ssr/platform` brings in both compilers. Its `generate` helper infers the
import path of `dist-go` from the enclosing module and the application's directory.
Use `importPath` to override that destination. The separate `runtimeModule`
option changes the source of the Go runtime and Go ports for a fork that has
its own module path. It also works with `compile` and `compileFiles`.

## Review generated Go (temporary)

While go-ssr is experimental, exclude `dist-go/` from your linters and keep it in version control.
Commit the generated Go alongside changes to your source
files or go-ssr version so reviewers can see how the output changed.

`node platform/generate.mjs --check` verifies that the generated files are
up to date. They can still compile and behave differently from your original
code. To help catch transpilation bugs, add this instruction to your project's
`AGENTS.md` or equivalent review guidelines.

```markdown
While go-ssr is experimental, review every change in dist-go/ against the
corresponding Vue or TypeScript source. Check that conditions, escaping
and data handling preserve the original behavior. Flag suspected
transpilation bugs with both file locations.
Regenerate the Go files instead of editing them by hand.
```

## Configure Vite

The minimal Vite config uses the app directory as its root.

```ts
import { vueGo } from '@go-ssr/platform/vite'

export default vueGo({ root: new URL('./', import.meta.url) })
```

By default the dev server runs `platform/generate.mjs`, builds the Go package
in `platform/` with the `dev` tag and discovers styles from `/platform/entry-client.ts`.
Set `platformDir` for a different app-relative directory, `clientEntry` for
a different browser entry URL, `tags` for additional Go tags and `watch` for
extra files or directories relative to the app. Vite watches the enclosing
`go.mod` and `go.sum` automatically.

Include `@go-ssr/runtime/macros` in `compilerOptions.types` in `tsconfig.json`
for the `$clientOnly` declaration. See the [dashboard TypeScript config](../../samples/dashboard/tsconfig.json).

## Connect the entry points

1. Register the root, routes and middleware with `defineApp` in [app.ts](../../samples/dashboard/platform/app.ts).
2. Mount the client from [entry-client.ts](../../samples/dashboard/platform/entry-client.ts).
   Keep the [state and HTML markers](architecture.md#from-request-to-hydration) in the app shell.
3. Set up the Go HTTP handler to [match the route and render the page](../../samples/dashboard/platform/http.go).
   Use the [development entry](../../samples/dashboard/platform/dev.go) for Vite and the
   [production entry](../../samples/dashboard/platform/main.go) for the standalone server.

## Embedded browser assets

The client builds for both samples run [precompression](../../scripts/precompress.mjs)
after Vite. JavaScript, CSS and other compressible files in `dist/client/assets/`
get Brotli and gzip variants when those variants are smaller. The executable
contains the original files, the smaller variants and an index of their ETags.
The [Go handler](../../packages/platform/go/assets/assets.go) reads the index once at startup and
serves the requested representation directly from the embedded filesystem.

- Use the original asset URL. The server honors `Accept-Encoding` preferences,
  favors Brotli on ties and sets `Vary: Accept-Encoding`.
- Vite manifest entries with a fingerprint in the filename get
  `Cache-Control: public, max-age=31536000, immutable`. Changing the content
  produces a new URL.
- Stable URLs such as `/assets/NOTICES.txt` use `no-cache` so clients revalidate
  with an ETag. Unchanged representations can return HTTP 304.
- This policy applies to embedded assets only. SSR HTML, API responses and the
  Vite and Node reference servers keep their existing behavior.

## License

The project is available under the [MIT license](../../LICENSE). The Go ports
retain the upstream notices for [Pinia](../../go-forks/pinia/LICENSE),
[Vue Router](../../go-forks/vue-router/LICENSE) and [Vuetify](../../go-forks/vuetify/LICENSE.md).

The Vite preset emits `assets/NOTICES.txt` for each production client and
reference server build. The production HTML links to the browser notices at
`/assets/NOTICES.txt`. Keep these files with the corresponding bundles.
Vite inventories bundled npm packages. Use the [dashboard config](../../samples/dashboard/vite.config.ts)
as an example of adding notices for assets and separately licensed code.
Review any linked packages and dependencies that ship their own additional notices.

Use the `notices` option in `vueGo` for extra license files, for example
`notices: { 'My font': new URL('./licenses/font.txt', import.meta.url) }`.
If a bundled package lacks a license file, supply its verified license text
under its exact package name.

The playground, dashboard and portfolio service each embed the same
[Go notices](../../internal/notices/NOTICES.txt). Run any of the binaries with
`-licenses` to print them without starting a server. After changing Go dependencies,
run `go mod download` and `npm run generate:notices`, then review the updated texts.
`npm test` runs `npm run check:notices` after building both samples and their reference
servers. The check compares the embedded notices with the licenses on disk and
the modules linked into each binary.
