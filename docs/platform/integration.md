# Use go-ssr in your app

[go-ssr](../../README.md) / [Documentation](../README.md) / [Platform](../README.md#platform)

Use the npm packages to build your Vue frontend and generate Go source.
Import the [Go platform](../../packages/platform-vue/go) and [runtime](../../packages/runtime/go)
in your server to render pages and serve the client bundle.

This guide links to the [dashboard example](../../samples/dashboard) for working
entry points. Its portfolio service, extra watch paths and build tags are specific
to that demo.

## Start a project

Use the [consumer project](../../tests/consumer/fixture) as a minimal example.
Install the packages below and configure your browser entry in `go-ssr.config.ts`.
Set `vite.platformDir` to your server's directory and [mount the handlers](#mount-on-your-go-server).
For unpublished packages, see [Local packages](#local-packages).

Use `go-ssr generate` if you already have a production build command.
Use `go-ssr generate --check` to check native output and registered templates
without writing files.

Include `.go-ssr/**/*.ts` in your TypeScript project. Import `RouteName`,
`LayoutName`, `MiddlewareName`, `PageMetadata`, `Configuration`, `SharedContext`
or `BrowserContext` as types from `.go-ssr/application`. The generator
derives them from the config, pages and plugin setup results. A plugin
named `dialog.client.ts` contributes only to `BrowserContext`. Use
`definePage({ meta: { layout: 'library' } })` to reference
`src/layouts/library.go.vue`. Other metadata must consist of JSON literals.
The generator validates layout names before compiling the application.

## Install matching versions

Use Node 26 and Go 1.26 or later. Start with a Go module and an app directory containing `src/App.go.vue`.
For an unpublished build, [pack the workspace locally](#local-packages).

The four npm libraries share a version. The corresponding Go module is
`github.com/madeofsun/go-ssr`. Once the npm packages and Go tag for 0.1.0 are published,
install the matching versions in an application with its own `go.mod`.

```sh
npm install @go-ssr/platform-vue@0.1.0 @go-ssr/runtime@0.1.0 vue@3.5.48 vue-router@5.7.6 pinia@4.1.1 @pinia/colada@2.0.4
npm install -D vite@8.4.5
go get github.com/madeofsun/go-ssr/packages/platform-vue/go@v0.1.0
```

## Local packages

Run `npm run dev:registry` in the workspace to serve all four libraries from
the current checkout. It runs `npm pack` at startup and keeps the archives in
memory. It listens only on `127.0.0.1:4873` and accepts reads only. Stop it
with Ctrl+C and restart it after edits.

In a disposable app outside the workspace, add this line to the app's `.npmrc`.
It routes only the `@go-ssr` scope to the local registry. Vue and other
third-party dependencies still come from your usual registry.

```ini
@go-ssr:registry=http://127.0.0.1:4873/
```

Use the install commands above for the npm packages. For Go, point the app
at your checkout before resolving imports.

```sh
go mod edit -replace=github.com/madeofsun/go-ssr=/absolute/path/to/vue-go-ssr
```

Local builds reuse the package version. Start with a fresh app when testing
a new snapshot to avoid reusing a locked tarball. Keep local registry URLs
and filesystem replacements out of release lockfiles and modules.

Run `npm run test:consumer` from the workspace for a repeatable installation
check. It starts its own registry on a free port, installs the packages in
a temporary copy of the [example app](../../tests/consumer/testdata), and
checks the lockfile and public entry points. It runs strict `vue-tsc` checks,
uses a local Go module replacement, builds the executable, checks embedded assets and exercises
hydration with Playwright Chromium or Chrome. It cleans up on exit.
Run [all local checks](../samples/running.md#local-checks) with `npm run test:local`.

To pack the libraries locally after installing workspace dependencies, run
`npm run pack:packages` from the workspace root. It writes the archives to `dist/packages/`.
Install all four tarballs together for an unpublished version. For local Go
development, use a `go.work` file or a `replace` directive pointing to this checkout.

## Generate Go

Create `platform/generate.mjs` in your app. List shared TypeScript modules in
`sharedSources`. Omit it if you have none. The generator discovers file-based pages
and middleware, then follows static component imports from `src/App.go.vue`
and every page, including imports inside child components.

```js
import { generate } from '@go-ssr/platform-vue/generate'

await generate({
  root: new URL('../', import.meta.url),
  sharedSources: ['src/core/books.go.ts'],
})
```

For example, in `src/pages/index.go.vue` import a row component in `<script setup lang="ts">`.

```ts
import BookRow from '../components/BookRow.go.vue'
```

Use `<BookRow>` in the template. The generator includes the row automatically.
The optional `components` map still accepts extra entry points by name and path.

Run `node platform/generate.mjs` from the app directory. Pass `--check` to verify
the Go output without rewriting it. Run `node platform/generate.mjs --types`
before type checking to create `.go-ssr/typed-router.d.ts`. Include that file
in your TypeScript configuration.

`@go-ssr/platform-vue` brings in both compilers. Its `generate` helper infers the
import path of `.go-ssr/go` from the enclosing module and the application's directory.
Use `importPath` to override that destination. The separate `runtimeModule`
option changes the source of the Go runtime and Go ports for a fork that has
its own module path. It also works with `compile` and `compileFiles`.

## Generate source and types

Export your project configuration from `go-ssr.config.ts`. Use a module’s `setup()`
to register generated source or TypeScript declarations. A template can
return its contents from an async function. List the files and directories
that those functions read in `watch` to regenerate on edits during development.

```ts
import { readFile } from 'node:fs/promises'
import { defineModule, defineProject } from '@go-ssr/platform-vue/project'

const site = defineModule({
  name: 'site',
  setup(_, ctx) {
    ctx.addTemplate({
      filename: 'site.go.ts',
      contents: async () => {
        const title = await readFile(new URL('./site-title.txt', import.meta.url), 'utf8')
        return `export const siteTitle = (): string => ${JSON.stringify(title.trim())}`
      },
    })
    ctx.addTypeTemplate({
      filename: 'page-meta.d.ts',
      contents: 'interface SitePageMeta { section: string }',
    })
  },
})

export default defineProject({
  root: new URL('./', import.meta.url),
  watch: ['site-title.txt'],
  modules: [site()],
})
```

Each registration returns its project-relative output path. Import application
source explicitly, for example from `../.go-ssr/templates/site.go` in `src/App.go.vue`.
The generator compiles `.go.ts` templates to Go alongside the app. Add
`.go-ssr/types.d.ts` to `include` in `tsconfig.json` to load all registered
declarations. Generate types before checking the application on a clean checkout.
The generator removes template output when you remove its registration.

## Review generated Go (temporary)

While go-ssr is experimental, exclude `.go-ssr/go/` from your linters and keep it in version control.
Commit the generated Go alongside changes to your source
files or go-ssr version so reviewers can see how the output changed. Go skips
dot directories during recursive package discovery. Pass `./.go-ssr/go/...`
explicitly to `go build` and `go test` from the app directory.

`node platform/generate.mjs --check` verifies that the generated files are
up to date. They can still compile and behave differently from your original
code. To help catch transpilation bugs, add this instruction to your project's
`AGENTS.md` or equivalent review guidelines.

```markdown
While go-ssr is experimental, review every change in .go-ssr/go/ against the
corresponding Vue or TypeScript source. Check that conditions, escaping
and data handling preserve the original behavior. Flag suspected
transpilation bugs with both file locations.
Regenerate the Go files instead of editing them by hand.
```

## Configure Vite

The minimal Vite config uses the app directory as its root.

```ts
import { vueGo } from '@go-ssr/platform-vue/vite'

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

## Install a build module

Call the function returned by `defineModule()` to configure a module. Add the
result to `modules` in `go-ssr.config.ts`. A module receives its typed
options in `setup()`. When the module declares `defaults`, callers can
supply any subset of the options to override them.

```ts
import { defineModule, defineProject } from '@go-ssr/platform-vue/project'

const account = defineModule({
  name: 'account',
  defaults: { stylesheet: true },
  setup(options, ctx) {
    ctx.addPage({ filename: 'login.go.vue', source: new URL('./account/Login.go.vue', import.meta.url) })
    if (options.stylesheet) ctx.addCSS(new URL('./account/style.css', import.meta.url))
  },
})

export default defineProject({
  root: new URL('./', import.meta.url),
  modules: [account({ stylesheet: false })],
})
```

Use `dependsOn` for required module names and `optionalDependencies` for
module names that must run first when present. Declare every enabled module
in `modules`. Each module's setup completes before its dependents run.

Fields passed to `addPage()`, `addLayout()`, `addMiddleware()`, and
`addPlugin()` are the logical `filename` under the corresponding app
directory and a `source` URL or project-relative path. To register generated
source, pass the path returned by `addTemplate()` as `source`. Module setup
can also register type templates, Vite plugins, and Vite configuration with
`addTypeTemplate()`, `addVitePlugin()`, and `extendViteConfig()`.

Use `projectVite()` in `vite.config.ts` to apply module registrations to the
client build. Styles can be file URLs, paths relative to the project such as
`./styles.css`, or package imports such as `example/styles.css`.

```ts
import { resolveProject } from '@go-ssr/platform-vue/project'
import { projectVite } from '@go-ssr/platform-vue/vite'
import project from './go-ssr.config'

export default projectVite(await resolveProject(project))
```

## Connect the entry points

1. Register the root, routes and middleware with `defineApp` in [app.ts](../../samples/dashboard/platform/app.ts).
2. Mount the client from [entry-client.ts](../../samples/dashboard/platform/entry-client.ts).
   Keep the [state and HTML markers](architecture.md#from-request-to-hydration) in the app shell.
3. Set up the Go HTTP handler to [match the route and render the page](../../samples/dashboard/platform/http.go).
   Use the [development entry](../../samples/dashboard/platform/dev.go) for Vite and the
   [production entry](../../samples/dashboard/platform/main.go) for the standalone server.

## Mount on your Go server

Use `platform.NewHandlers` to add SSR to your host's mux. Supply the route
matcher and document callback from your generated app.

```go
handlers, err := platform.NewHandlers(platform.Embedded(files), platform.HandlerOptions{
	Match: vueApp.MatchRoute,
	Document: func(w http.ResponseWriter, r *http.Request, page *platform.Page) {
		page.Render(vueApp.RenderApp)
	},
})
if err != nil {
	return err
}

handlers.Assets.Mount(mux)
mux.Handle("/__data/", requireSession(http.StripPrefix("/__data", handlers.Navigation)))
mux.Handle("/", requireSession(handlers.Document))
```

In this example, `mux` is the host's `http.ServeMux`, and `requireSession` is
the host's authentication middleware. Apply the same access checks to both page
handlers. Register your API on the same mux. See the [external Go host fixture](../../tests/consumer/testdata/main.go).

Both page handlers accept GET and HEAD and set `Cache-Control: no-store`.
They match the route and run its middleware before invoking a response callback.
Set `Prepare` for route-specific authorization, input checks, or request-local
state before route middleware. Set `DataClient` to pass your upstream client
to route middleware and async setup.

With the mounts above, `GET /__data/books?sort=title` targets
`/books?sort=title`. Set `NavigationData` to return public data under the
JSON `data` key. A successful response without data is `{}`. A redirect
from route middleware returns `{"redirect":"/target"}` with HTTP 200.
Request the new data URL through the same handler if you follow the redirect.

Set `Logger` to a `*slog.Logger` for access records and `Tracer` to start a trace
operation for each page request. Use `platform.Vite` in development when
Vite provides the transformed shell. In that case Vite serves the browser
assets and `handlers.Assets` is nil.

## Embedded browser assets

Run `vite build` with the `vueGo` preset before building your Go binary.
The preset writes `dist/client/index.html`, the browser assets and the required
`dist/client/asset-index.json`. Embed the entire `dist/client` directory as in
[main.go](../../tests/consumer/testdata/main.go). Use `//go:embed all:dist/client` to include underscore-prefixed directories.
`handlers.Mount(mux)` registers the document catch-all, navigation data,
`/__static/` for the Vite build and exact routes for standalone public files.
For example, `public/robots.txt` becomes `/robots.txt`. Import application
assets through Vite. The build rejects `public/assets/`.

The [asset plugin](../../packages/platform-vue/src/assets.ts) creates Brotli and
gzip variants for compressible files when they are smaller. Set
`precompress: false` in `vueGo` to skip compression and keep the index. The executable
contains the original files, the smaller variants and an index of their ETags.
The [Go handler](../../packages/platform-vue/go/assets/assets.go) reads the index once at startup and
serves the requested representation directly from the embedded filesystem.

- Use the original asset URL. The server honors `Accept-Encoding` preferences,
  favors Brotli on ties and sets `Vary: Accept-Encoding`.
- Vite bundle files with a fingerprint in the filename get
  `Cache-Control: public, max-age=31536000, immutable`. Changing the content
  produces a new URL.
- Stable URLs such as `/__static/NOTICES.txt` use `no-cache` so clients revalidate
  with an ETag. Unchanged representations can return HTTP 304.
- This policy applies to embedded assets only. SSR HTML, API responses and the
  Vite and Node reference servers keep their existing behavior.

## License

The project is available under the [MIT license](../../LICENSE). The Go ports
retain the upstream notices for [Pinia Colada](../../go-forks/colada/LICENSE), [Pinia](../../go-forks/pinia/LICENSE),
[Vue Router](../../go-forks/vue-router/LICENSE) and [Vuetify](../../go-forks/vuetify/LICENSE.md).

The Vite preset emits `assets/NOTICES.txt` for each production client and
reference server build. The production HTML links to the browser notices at
`/__static/NOTICES.txt`. Keep these files with the corresponding bundles.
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

## Discover runtime plugins

Put plugin files in `src/plugins`. A module can register the same files
with `addPlugin({ filename, source })`. Each filename selects one form.

- `name.go.ts` defines a shared plugin. Use a named `definePlugin` import
  from `@go-ssr/platform-vue` and a default export. Setup can publish
  JSON literals, read `ctx.injections.name`, register an after-render
  collector and return a `provide` object.
- `name.ts` and `name.go` form a pair. Export a `platform.Plugin` variable
  called `PluginName` in the Go package. For example, `02-session.go`
  exports `Plugin02Session`. The two implementations must agree on their
  dependencies and public services.
- `name.client.ts` runs in the browser. Shared services exclude these files.

Pass `vueApp.Plugins()` to `HandlerOptions.Plugins`. Import `plugins` and
`middleware` from `.go-ssr/templates/registrations.client` in your
[client entry](../../tests/consumer/fixture/platform/entry-client.ts).
For a Node reference renderer, import the matching exports from
`.go-ssr/templates/registrations.server`. That entry excludes browser modules
before evaluation, including top-level DOM access. Shared plugins can only
depend on other shared or paired plugins.

Merge the module's global middleware with the app's global middleware.
Regenerate when you add or rename a file.
