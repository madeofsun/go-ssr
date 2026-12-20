# Vue SSR in native Go

The playground serves the same Vue client from two SSR implementations. Vue 3.5.26
provides the reference in Node. The [handwritten Go renderer](apps/playground/native/render.go)
runs natively and embeds the Vite browser assets and public fixture data in one
executable. The compiler is still to come.

## Run

Use Go 1.21+, Node 22.13+ with npm, and a POSIX shell. Install the workspace
dependencies from the lockfile once.

```sh
npx pnpm@10.18.3 install --frozen-lockfile
```

The browser tests use Playwright Chromium or locally installed Google Chrome.
If neither is available, run `npx playwright install chromium`.

```sh
npm test
./dist/playground
```

Open [the native reading list](http://127.0.0.1:4174/reading) and toggle **Unread only**.
Try [the empty list](http://127.0.0.1:4174/empty) and [escaping cases](http://127.0.0.1:4174/escaping).
Run `npm run preview` in another terminal for the [Vue reference](http://127.0.0.1:4173).

The Go preview loads embedded public JSON at startup and renders fresh HTML for
each request. It can run outside the repo without Node. To rebuild without running
tests, run `npm run build` for the Vite bundles followed by `npm run build:go`
to embed the current client and fixtures. There is no watch server.

## What must match

- [App.vue](apps/playground/src/App.vue) uses typed props, a computed list,
  a nested component, conditional content and a client-side filter. The Go version
  renders the initial unfiltered state. Vue takes over interactivity in the browser.
- [Inputs](tests/fixtures) are JSON. [Expected HTML](tests/expected) is the exact
  UTF-8 output of Vue's renderToString, without the page shell or trailing newline.
  Preserve the fragment and conditional comments. Review any changes to these files
  against the pinned Vue renderer before accepting them.
- [Go tests](apps/playground/native/render_test.go) and [Vue tests](tests/reference.test.mjs)
  compare output with those files. Run `npm run test:go` independently of Vite.
  The npm scripts include a local linker workaround for Go 1.21 on Apple Silicon.
- [Browser tests](tests/hydration.test.mjs) compare both HTTP responses to live Vue
  output. They capture the original server elements, check that Vue keeps them during
  hydration, then exercise the filter. They also check that script-like text remains
  data. The fixtures cover missing, null and empty authors, an empty list, escaped
  attributes, Unicode and large string IDs.

## Benchmark

Run `npm run bench` to compare [Go](apps/playground/native/render_test.go) and
[production Vue SSR](tests/bench.mjs) on 0, 3 and 1,000 books. Both start with
decoded inputs and produce the application HTML string. The 1,000-row input cycles
through the reading fixture with unique IDs. Vue creates an app per render. Go
calls a specialized function with a local buffer. Go also reports allocations.

These measurements exclude data loading, HTTP, page assembly, JSON serialization
and browser hydration. They measure this handwritten implementation only. Use
repeated runs on the same machine when evaluating changes.

## Compiler direction

The [Go runtime](go/ssr) supports the operations used by these fixtures, including
escaping, static attribute names and Vue hydration markers. StringLen counts UTF-16
code units for valid UTF-8. Optional[*string] distinguishes missing, null and empty
strings when decoding into a fresh struct. General optional-value semantics remain open.

Shared TypeScript stays limited to simple presentation logic. The future compiler
will reject unsupported syntax and imports. Browser behavior and Go services stay
in separate modules. Use one typed client contract with a Go implementation during
SSR and a JS implementation for browser requests. Serialize the initial result once
so hydration doesn't repeat the request.

Keep rendering synchronous. Plan explicit PromiseRoutine operations for asynchronous
work and timers outside rendering, with Go request context propagation. Shared code
should avoid raw Promise helpers and timers. Cancellation and error semantics are
still open. The reference app has no compiler constraints yet.
