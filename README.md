# Vue SSR in native Go

The first iteration establishes the reference output for a future Go compiler and renderer.
The playground uses Vue 3.5.26 and Vite. Only the reference server runs JavaScript.
The production goal is a Go binary that renders HTML directly and serves a normal Vue client.

## Run the reference

Use Node 22.13 or newer with npm. From the workspace root, install from the pnpm lockfile once.

```sh
npx pnpm@10.18.3 install --frozen-lockfile
```

The browser tests use Playwright Chromium or locally installed Google Chrome.
If neither is available, run `npx playwright install chromium`.

```sh
npm test
npm run preview
```

Open [the reading list](http://127.0.0.1:4173) and toggle **Unread only**.
The preview renders each request from the built server bundle.
Run `npm run build` after edits if you skip the tests. There is no watch server.

## What must match

- [The playground](apps/playground/src/App.vue) renders typed props, a computed list,
  a nested component, conditional content and a client-side filter.
- [Inputs](tests/fixtures) are JSON. [Expected HTML](tests/expected) is the exact
  UTF-8 output of Vue's renderToString, without the page shell or trailing newline.
  Preserve the fragment and conditional comments. Review any changes to these files
  against the pinned Vue renderer before accepting them.
- [Reference tests](tests/reference.test.mjs) compare raw output. Run them after a
  build with `node --test tests/reference.test.mjs`.
- [Browser tests](tests/hydration.test.mjs) capture the original server elements,
  check that Vue keeps them during hydration, then exercise the filter. They also
  check that script-like text remains data. The fixtures cover missing, null and
  empty authors, an empty list, escaped attributes, Unicode and large string IDs.

## Design for the native target

The next step is a small Go port of the rendering operations used by these fixtures.
Compare the same inputs and expected output, then hydrate the Go HTML with the
existing browser bundle. Benchmark rendering separately from HTTP and data fetching.

Shared TypeScript stays limited to simple presentation logic. The future compiler
will reject unsupported syntax and imports. Browser behavior and Go services stay
in separate modules. Use one typed client contract with a Go implementation during
SSR and a JS implementation for browser requests. Serialize the initial result once
so hydration doesn't repeat the request.

Keep rendering synchronous. Plan explicit PromiseRoutine operations for asynchronous
work and timers outside rendering, with Go request context propagation. Shared code
should avoid raw Promise helpers and timers. Lower string length to a Go helper that
counts UTF-16 code units. Go's built-in string length counts bytes. The exact rules
for optional values, cancellation and errors are still open. None of these compiler
constraints are enforced by the reference app yet.
