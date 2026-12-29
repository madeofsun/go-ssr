import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { compile, vueGoBoundaries } from '@go-ssr/compiler-vue'

const bundle = async (t, side, files, parent = import.meta.dirname) => {
  // Resolve optional dependencies from the app that uses them.
  const root = mkdtempSync(join(parent, '.vue-boundary-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))

  for (const [file, source] of Object.entries(files)) {
    const target = join(root, 'src', file)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, source)
  }

  const entry = join(root, 'src', 'entry-' + side + '.ts')
  const boundaries = vueGoBoundaries()
  const result = await build({
    configFile: false,
    root,
    logLevel: 'silent',
    plugins: [boundaries, vue({ features: { componentIdGenerator: boundaries.api.componentIdGenerator } })],
    build: {
      ssr: side === 'server' ? entry : false,
      write: false,
      minify: false,
      rolldownOptions: { input: entry, preserveEntrySignatures: 'strict' },
    },
  })
  return result.output.map(chunk => chunk.code).join('\n')
}

const files = {
  'entry-client.ts': "import './ui.client'; import './common'",
  'entry-server.ts': "import './private.server'; import './common'",
  'ui.client.ts': "console.log('client-marker')",
  'private.server.ts': "console.log('server-marker')",
  'common.ts': "console.log('shared-marker')",
}

test('Vite includes shared code and only the matching side of the graph', async t => {
  for (const side of ['server', 'client']) {
    const code = await bundle(t, side, files)
    assert.ok(code.includes('shared-marker'))
    assert.ok(code.includes(side + '-marker'))
    assert.ok(!code.includes((side === 'server' ? 'client' : 'server') + '-marker'))
  }
})

test('SSR drops the local widget before resolving its import and keeps the fallback', async t => {
  const page = `<script setup lang="ts">
    import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
    import Editor from './Missing.go.vue'
  </script>
  <template><ClientOnly>
    <Editor title="client-marker" />
    <template #fallback><p>server-placeholder</p></template>
  </ClientOnly></template>`
  const inputs = { 'entry-server.ts': "export { default } from './Page.go.vue'", 'Page.go.vue': page }
  const code = await bundle(t, 'server', inputs)

  assert.match(code, /server-placeholder/)
  assert.doesNotMatch(code, /Missing\.go|client-marker/)
  await assert.rejects(
    bundle(t, 'server', {
      ...inputs,
      'Page.go.vue': page.replace('<p>server-placeholder</p>', '<Editor/>'),
    }),
    /Missing\.go\.vue/,
  )
  await assert.rejects(
    bundle(t, 'server', {
      ...inputs,
      'Page.go.vue': page.replace('Missing.go.vue', 'Missing.client.vue'),
    }),
    /ClientOnly/,
  )
})

test('plain Vue components and their nested dependencies stay in the ClientOnly subtree', async t => {
  const sources = {
    'entry-server.ts': "export { default } from './Page.go.vue'",
    'entry-client.ts': "export { default } from './Page.go.vue'",
    'Page.go.vue': `<script setup lang="ts">
      import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
      import TextEditor from './Editor.vue'
    </script><template><ClientOnly>
      <template #default><div><text-editor/></div></template>
      <template #fallback><p>server-placeholder</p></template>
    </ClientOnly></template>`,
  }
  const server = await bundle(t, 'server', sources)

  assert.match(server, /server-placeholder/)
  assert.doesNotMatch(server, /Editor\.vue|text-editor/)
  const widgets = {
    ...sources,
    'Editor.vue': `<script setup lang="ts">
      import Toolbar from './Toolbar.vue'
      import { label } from './ui.client'
      const labels = new Map([['name', label]])
    </script><template><Toolbar/>{{ labels.get('name') }}</template><style scoped>p { color: red }</style>`,
    'Toolbar.vue': '<template><p>browser-toolbar</p></template>',
    'ui.client.ts': "export const label = 'browser-label'",
  }
  const client = await bundle(t, 'client', widgets)

  assert.match(client, /browser-toolbar/)
  assert.match(client, /browser-label/)
  await assert.rejects(
    bundle(t, 'client', {
      ...widgets,
      'Toolbar.vue': `<script setup>const emit$ = defineEmits(['save'])</script><template><button/></template>`,
    }),
    /Toolbar\.vue:\d+:\d+: defineEmits requires a separate const emit/,
  )
  await assert.rejects(
    bundle(t, 'client', { ...widgets, 'Toolbar.vue': `<template><button @click="$emit('save')"/></template>` }),
    /Toolbar\.vue:\d+:\d+: \$emit is forbidden/,
  )
  await assert.rejects(
    bundle(t, 'client', {
      ...widgets,
      'Editor.vue': `<script setup>import './private.server'</script><template><main/></template>`,
    }),
    /client code cannot import server-only/,
  )

  for (const side of ['server', 'client']) {
    await assert.rejects(
      bundle(t, side, {
        ...widgets,
        'Page.go.vue': sources['Page.go.vue'].replace('<p>server-placeholder</p>', '<TextEditor/>'),
      }),
      /ClientOnly default slot/,
    )
  }
})

for (const side of ['server', 'client']) {
  test(`Vite ${side} enforces emit before stripping shared event handlers`, async t => {
    const buildPage = source =>
      bundle(t, side, {
        [`entry-${side}.ts`]: "export { default } from './Page.go.vue'",
        'Page.go.vue': source,
      })

    await assert.rejects(
      buildPage(`<script setup lang="ts">function save() { $clientOnly() }</script>
      <template><button @click="save"/></template>`),
      /requires one inline function/,
    )

    const bare = '<script setup lang="ts">defineEmits<{ save: [] }>()</script><template><p/></template>'
    await assert.rejects(buildPage(bare), /defineEmits requires a top-level const emit/)
    await assert.rejects(buildPage(`<template><button @click="$emit('save')"/></template>`), /\$emit is forbidden/)
  })

  test(`Vite ${side} rejects a renamed client function used in shared markup`, async t => {
    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: "export { default } from './Page.go.vue'",
        'Page.go.vue': `<script setup lang="ts">import { read as title } from './utils/read.go'</script>
        <template><p>{{ title() }}</p></template>`,
        'utils/read.go.ts': `export const read = $clientOnly(() => document.title)`,
      }),
      /Page\.go\.vue:\d+:\d+: Browser-only binding title.*template → title/,
    )
  })

  for (const filename of ['Plain.vue', 'Widget.client.vue', 'Container.server.vue']) {
    test(`Vite ${side} rejects ${filename} even from a platform entry`, async t => {
      await assert.rejects(
        bundle(t, side, {
          [`entry-${side}.ts`]: `export { default } from './${filename}'`,
          [filename]: '<template><p/></template>',
        }),
        /ClientOnly/,
      )
    })
  }
}

test('type-only and browser-only imports cannot bypass ClientOnly', async t => {
  await assert.rejects(
    bundle(t, 'client', {
      'entry-client.ts': "import type Widget from './Widget.vue'",
    }),
    /ClientOnly/,
  )
  await assert.rejects(
    bundle(t, 'client', {
      'entry-client.ts': "export { load } from './load.go'",
      'load.go.ts': "export const load = $clientOnly(async () => { return await import('./Widget.vue?raw') })",
    }),
    /ClientOnly/,
  )
})

test('only the browser resolves event and lifecycle dependencies in mixed Vue and TS sources', async t => {
  const sources = {
    'entry-server.ts': "export { default } from './Page.go.vue'",
    'entry-client.ts': "export { default } from './Page.go.vue'",
    'Page.go.vue': `<script setup lang="ts">
      import { ref, onMounted as mount, computed } from 'vue'
      import { save as persist, double } from './numbers.go'
      import { report } from './report.client'
      type Events = { changed: [value: number] }
      const emit = defineEmits<Events>()
      const count = ref(2)
      const doubled = computed(() => double(count.value))
      const increment = $clientOnly(() => { persist(++count.value); emit('changed', count.value) })
      mount(() => report(window.name))
    </script><template><button @click="increment">{{ doubled }}</button></template>`,
    'numbers.go.ts': `import store from './store.client'
      export const save = $clientOnly((value: number) => { store('save-marker', value) })
      export function double(value: number) { return value * 2 }`,
  }
  // Both .client modules are deliberately absent during the server build.
  const server = await bundle(t, 'server', sources)
  assert.match(server, /double\(/)
  assert.match(server, /emits: \["changed"\]/)
  assert.doesNotMatch(server, /increment|save-marker|report\.client|store\.client|window\.name/)

  const client = await bundle(t, 'client', {
    ...sources,
    'store.client.ts': 'export default (key, n) => localStorage.setItem(key, String(n))',
    'report.client.ts': "export function report(name) { console.log('mounted-marker', name) }",
  })

  assert.doesNotMatch(client, /\$clientOnly/)
  assert.match(client, /save-marker/)
  assert.match(client, /mounted-marker/)
  assert.match(client, /increment/)

  const go = compile({
    packageName: 'demo',
    components: { Page: { filename: 'Page.go.vue', source: sources['Page.go.vue'] } },
    modules: { 'numbers.go.ts': sources['numbers.go.ts'] },
  })

  assert.doesNotMatch(go, /increment|save-marker|report|store\.client/)
})

test('ordinary shared TS can use JS libraries and Vite syntax without a Go pairing', async t => {
  const code = await bundle(t, 'client', {
    ...files,
    'common.ts': "import type { Data } from 'js-library'; console.log(import.meta.glob('./plain.ts'))",
    'plain.ts': "export class Title { value = 'ordinary'.toUpperCase() }; export const title = new Title()",
  })
  assert.ok(code.includes('plain.ts'))
})

for (const [source, error] of [
  ['export class User {}', /shared\.go\.ts:1:8: Classes are forbidden/],
  ['export const user = class {}', /Classes are forbidden/],
  ["import type { Data } from 'js-library'", /paired Go implementation/],
  ["import type { Data } from './common'", /must use a \*\.go\.ts/],
  ["import './private.server'", /shared code cannot import server-only/],
  ["import.meta.glob('./*.ts')", /explicit imports/],
  ['export const load = (p: string) => import(p)', /literal module path/],
]) {
  test(`native TS rejects ${source} in Vite`, async t => {
    await assert.rejects(
      bundle(t, 'client', { ...files, 'entry-client.ts': "import './shared.go'", 'shared.go.ts': source }),
      error,
    )
  })
}

for (const [side, file, source, error] of [
  ['client', 'common.ts', "export * from './private.server'", /common.ts:1:1: shared code cannot import server-only/],
  ['server', 'common.ts', "import './ui.client'", /shared code cannot import client-only/],
  ['client', 'ui.client.ts', "import('./private.server?raw')", /client code cannot import server-only/],
  ['server', 'private.server.ts', "import type { Foo } from './ui.client'", /server code cannot import client-only/],
  ['client', 'ui.client.ts', "import 'node:fs'", /client code cannot import server-only/],
  ['client', 'ui.client.ts', "import '@go-ssr/compiler'", /client code cannot import server-only/],
  ['client', 'ui.client.ts', "import '@go-ssr/compiler/core'", /client code cannot import server-only/],
]) {
  test(`reject ${side} build with ${source}`, async t => {
    await assert.rejects(bundle(t, side, { ...files, [file]: source }), error)
  })
}

const sequential = readFileSync(new URL('../../../tests/fixtures/sequential.go.ts', import.meta.url), 'utf8')
const cleanup = readFileSync(new URL('../../../tests/fixtures/cleanup.go.ts', import.meta.url), 'utf8')
const parallel = readFileSync(new URL('../../../tests/fixtures/parallel.go.ts', import.meta.url), 'utf8')
const timers = readFileSync(new URL('../../../tests/fixtures/timers.go.ts', import.meta.url), 'utf8')

test('a mutable helper parameter can alias a readonly property accepted by TypeScript', async t => {
  const { default: ts } = await import('typescript')
  const source = `import { Routine } from '@go-ssr/runtime/async'
type Row = { readonly title: string }
type MutableRow = { title: string }
type Data = { readonly row: Row }
function rename(row: MutableRow): string {
  row.title = "new"
  return row.title
}
export async function inspect(data: Data) {
  return await Routine.parallel({
    writer: async () => rename(data.row),
    reader: async () => data.row.title,
  })
}`
  const dir = mkdtempSync(join(import.meta.dirname, '.routine-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const file = join(dir, 'shared.go.ts')
  writeFileSync(file, source)
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
  })

  assert.deepEqual(
    ts.getPreEmitDiagnostics(program).map(d => d.messageText),
    [],
  )

  const error = /shared\.go\.ts:6:3: Shared data is read-only/
  assert.throws(() => compile({ packageName: 'demo', modules: { 'shared.go.ts': source } }), error)

  for (const side of ['client', 'server']) {
    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: "import './shared.go'",
        'shared.go.ts': source,
      }),
      error,
    )
  }
})

const buildLoaders = async (t, side, module = sequential) => {
  const source = await bundle(t, side, {
    [`entry-${side}.ts`]: `export { Routine } from '@go-ssr/runtime/async'
      export * from './load.go'`,
    'load.go.ts': module,
  })
  const dir = mkdtempSync(join(import.meta.dirname, '.routine-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const entry = join(dir, 'index.mjs')
  writeFileSync(entry, source)
  return import(pathToFileURL(entry))
}

test('$clientOnly preserves parameter and return types and never runs a handler at setup', async t => {
  const handlers = `
    let calls = 0
    export const increment = $clientOnly((by: number) => ({ total: calls += by }),)
    export const label = $clientOnly(async (prefix: string) => prefix + calls)
    export const read = $clientOnly(function () { return calls })
  `
  const dir = mkdtempSync(join(import.meta.dirname, '.routine-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const file = join(dir, 'handlers.go.ts')
  writeFileSync(
    file,
    '/// <reference types="@go-ssr/runtime/macros" />\n' +
      handlers +
      `
    const total: number = increment(2).total
    const text: Promise<string> = label('total')
    // @ts-expect-error the parameter must remain numeric
    increment('2')
    // @ts-expect-error the callback result must retain its shape
    const wrong: string = increment(1).total
  `,
  )
  const { default: ts } = await import('typescript')
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    types: [],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2022,
  })

  assert.deepEqual(
    ts.getPreEmitDiagnostics(program).map(d => d.messageText),
    [],
  )

  const { read, increment, label } = await buildLoaders(t, 'client', handlers)
  assert.equal(read(), 0)
  assert.deepEqual(increment(3), { total: 3 })
  assert.equal(await label('sum='), 'sum=3')

  const server = await buildLoaders(t, 'server', handlers)
  assert.equal(server.increment, undefined)
  assert.equal(server.read, undefined)
  assert.equal(server.label, undefined)
})

const viewQuery = `
      import { defineQuery } from '@go-ssr/runtime/data'
      type Input = { page: string }
      type Row = { title: string }
      export type Result = {
        selected: Row
        rows: Row[]
        hint?: string
      }
      export const load = defineQuery<Input, Result>('/api/view',)
    `
const selected = { title: 'Overview' }
const viewResponses = [
  { selected, extra: 1 },
  { selected, rows: [selected] },
  { selected, rows: [null] },
  { selected: null },
  { selected, rows: [{ title: 2 }] },
]

test('generated Go decodes the same nested query responses as the Vite builds', t => {
  const dir = mkdtempSync(join(import.meta.dirname, '.routine-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const generated = join(dir, 'query.go')
  const runner = join(dir, 'main.go')
  writeFileSync(generated, compile({ packageName: 'main', modules: { 'load.go.ts': viewQuery } }))
  writeFileSync(
    runner,
    `package main
import ("encoding/json"; "os")
func main() {
  var rows []json.RawMessage
  if err := json.NewDecoder(os.Stdin).Decode(&rows); err != nil { panic(err) }
  results := make([]*Result, len(rows))
  for i, raw := range rows {
    var result Result
    if json.Unmarshal(raw, &result) == nil { results[i] = &result }
  }
  if err := json.NewEncoder(os.Stdout).Encode(results); err != nil { panic(err) }
}`,
  )

  const output = execFileSync('go', ['run', generated, runner], { input: JSON.stringify(viewResponses) })
  assert.deepEqual(JSON.parse(output), [{ selected, rows: [] }, { selected, rows: [selected] }, null, null, null])
})

test('a compiled browser POST query sends only the declared JSON data', async t => {
  const post = viewQuery
    .replace('page: string', 'page: number')
    .replace("'/api/view',", "'/api/view', { method: 'POST' }")
  const { load } = await buildLoaders(t, 'client', post)
  const controller = new AbortController()
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/view')
    assert.equal(options.method, 'POST')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.headers['Content-Type'], 'application/json')
    assert.deepEqual(JSON.parse(options.body), { page: 2 })
    assert.equal(options.signal, controller.signal)
    return Response.json({ selected, debug: true })
  })

  assert.deepEqual(await load({ page: 2, extra: true }, controller.signal), { selected, rows: [] })
  assert.equal(fetch.mock.callCount(), 1)
})

test('SSR setup, navigation and prefetch cannot send a mutation', async t => {
  const source = `
    import { PiniaColada } from '@pinia/colada'
    import { createPinia } from 'pinia'
    import { createSSRApp } from 'vue'
    import { defineMutation } from '@go-ssr/runtime/data'
    export function initialize() {
      const app = createSSRApp({}).use(createPinia()).use(PiniaColada)
      return app.runWithContext(() => defineMutation('/api/write').useMutation())
    }
  `
  const code = await bundle(t, 'server', { 'entry-server.ts': source })
  const dir = mkdtempSync(join(import.meta.dirname, '.mutation-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const entry = join(dir, 'index.mjs')
  writeFileSync(entry, code)
  const { initialize } = await import(pathToFileURL(entry))
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  const mutation = initialize()

  await assert.rejects(mutation.mutateAsync({}), /Mutations require a browser/)
  assert.equal(fetch.mock.callCount(), 0)
})

for (const side of ['client', 'server']) {
  test(`Vite ${side} uses the declared query parameters and response records`, async t => {
    const { load } = await buildLoaders(t, side, viewQuery)
    const responses = [...viewResponses]
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      assert.equal(url, '/api/view?page=A+B')
      assert.equal(options.credentials, 'omit')
      return Response.json(responses.shift())
    })
    const options = { page: 'A B', debug: 'yes' }

    assert.deepEqual(await load(options), { selected, rows: [] })
    assert.deepEqual(await load(options), { selected, rows: [selected] })
    await assert.rejects(load(options), /null array element/)
    await assert.rejects(load(options), /nested JSON record/)
    await assert.rejects(load(options), /field type/)
    await assert.rejects(load({}), /string query parameter page/)
  })

  test(`Vite ${side} preserves loader transforms alongside a browser-only export`, async t => {
    const { Routine, check, refresh } = await buildLoaders(
      t,
      side,
      `
      export const refresh = $clientOnly(async () => { return await Promise.resolve('refreshed') })
      ${sequential}`,
    )

    assert.equal(await Routine.run(Routine.createContext(), check), false)
    if (side === 'client') {
      assert.equal(await refresh(), 'refreshed')
    } else {
      assert.equal(refresh, undefined)
    }
  })

  test(`Vite ${side} injects independent contexts into nested and sequential loaders`, async t => {
    const { Routine, resolveName, warm, check } = await buildLoaders(t, side)
    const blocked = Promise.withResolvers()
    const started = Promise.withResolvers()
    const calls = []
    t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
      const key = new URL(url, 'https://test.invalid').searchParams.get('key')
      calls.push({ key, signal })
      if (key === 'slow') {
        started.resolve()
        await blocked.promise // deliberately ignore abort to exercise the post-await check
      }
      if (key === 'fail') throw new Error('unavailable')
      return Response.json({ name: key + '+' })
    })

    const owner = new AbortController()
    const a = Routine.createContext({ signal: owner.signal })
    const b = Routine.createContext()
    const first = Routine.run(a, resolveName, 'slow')
    await started.promise

    assert.deepEqual(
      calls.map(c => c.key),
      ['slow'],
    )
    assert.equal(await Routine.run(b, resolveName, 'fast'), 'fast+:fast++')
    assert.notEqual(calls[0].signal, calls[1].signal)
    assert.equal(calls[1].signal, calls[2].signal)

    owner.abort()
    blocked.resolve()

    await assert.rejects(first, { name: 'AbortError' })
    assert.equal(calls[0].signal.aborted, true)
    assert.equal(a.cancelled, true)
    assert.equal(b.cancelled, false)
    assert.equal(await Routine.run(b, check), false)
    assert.equal(await Routine.run(b, warm), undefined)
    await assert.rejects(Routine.run(b, resolveName, 'fail'), /unavailable/)

    b.cancel()
    await assert.rejects(Routine.run(b, resolveName, 'never'), { name: 'AbortError' })
    await assert.rejects(resolveName('direct'), /Routine.run/)
    await assert.rejects(
      Routine.run(a, async () => true),
      /compiled/,
    )
    assert.throws(() => Routine.CTX(), /compiled shared loader/)
    assert.deepEqual(
      calls.map(c => c.key),
      ['slow', 'fast', 'fast+', 'warm', 'fail'],
    )
  })

  test(`Vite ${side} preserves recovery, rethrow and cancellation at the loader boundary`, async t => {
    const { Routine, optional, recover, retry, resume, recoverVoid } = await buildLoaders(t, side)
    const root = Routine.createContext()
    const failed = new Error('original')
    const calls = []
    let backupFails = false
    t.mock.method(globalThis, 'fetch', async url => {
      const key = new URL(url, 'https://test.invalid').searchParams.get('key')
      calls.push(key)
      if (key === 'fail') throw failed
      if (key === 'backup' && backupFails) throw new Error('backup failed')
      if (key === 'timeout') throw new DOMException('late', 'TimeoutError')
      if (key === 'aborted') throw new DOMException('child cancelled', 'AbortError')
      if (key === 'cancel') root.cancel()
      return Response.json({ name: key + '+' })
    })

    assert.equal(await Routine.run(root, optional, 'fail'), null)
    assert.deepEqual(await Routine.run(root, optional, 'x'), { name: 'x+' })
    assert.equal(await Routine.run(root, recover, 'timeout'), 'late')
    assert.equal(await Routine.run(root, recover, 'aborted'), 'aborted')
    await assert.rejects(Routine.run(root, recover, 'fail'), e => e === failed)
    assert.equal(await Routine.run(root, retry, 'fail'), 'backup+:backup++')

    backupFails = true
    await assert.rejects(Routine.run(root, retry, 'fail'), e => e === failed)
    assert.equal(await Routine.run(root, resume, 'zero'), 0)
    assert.equal(await Routine.run(root, resume, 'fail'), 42)
    assert.equal(calls.at(-1), 'resumed')

    await Routine.run(root, recoverVoid, 'fail')
    assert.equal(calls.at(-1), 'fail')
    await Routine.run(root, recoverVoid, 'ok')

    assert.equal(calls.at(-1), 'warm')
    await assert.rejects(Routine.run(root, recover, 'cancel'), { name: 'AbortError' })
  })

  test(`Vite ${side} prioritizes cancellation over a rejecting transport with and without finally`, async t => {
    const { Routine, get, cleanupVoid } = await buildLoaders(t, side, cleanup)
    let root = Routine.createContext()
    t.mock.method(globalThis, 'fetch', async () => {
      root.cancel()
      throw new Error('transport failed during cancellation')
    })

    await assert.rejects(Routine.run(root, get, { key: 'cancel' }), { name: 'AbortError' })
    root = Routine.createContext()
    await assert.rejects(Routine.run(root, cleanupVoid, 'cancel'), { name: 'AbortError' })
  })

  test(`Vite ${side} runs synchronous finalizers once in lexical order`, async t => {
    const { Routine, nested, cleanupVoid } = await buildLoaders(t, side, cleanup)
    const root = Routine.createContext()
    const failed = new Error('original')
    const trace = []
    // formatUTC is the fixture's synchronous cleanup probe.
    const original = Date.prototype.toISOString
    t.mock.method(Date.prototype, 'toISOString', function () {
      trace.push(this.getTime())
      return original.call(this)
    })
    t.mock.method(globalThis, 'fetch', async url => {
      const key = new URL(url, 'https://test.invalid').searchParams.get('key')
      trace.push(key)
      if (key === 'fail') throw failed
      if (key === 'fallback' || key === 'retry') throw new Error('temporary')
      if (key === 'cancel') root.cancel()
      return Response.json({ value: key })
    })

    assert.equal(await Routine.run(root, nested, 'early'), 'early')
    assert.deepEqual(trace.splice(0), ['early', 1, 3])
    assert.equal(await Routine.run(root, nested, 'ok'), 'next')
    assert.deepEqual(trace.splice(0), ['ok', 1, 'next', 3])
    assert.equal(await Routine.run(root, nested, 'fallback'), '1970-01-01T00:00:00.002Z')
    assert.deepEqual(trace.splice(0), ['fallback', 1, 2, 3])
    await assert.rejects(Routine.run(root, nested, 'fail'), e => e === failed)
    assert.deepEqual(trace.splice(0), ['fail', 1, 3])
    await assert.rejects(Routine.run(root, nested, 'retry'), e => e === failed)
    assert.deepEqual(trace.splice(0), ['retry', 1, 'fail', 3])

    await Routine.run(root, cleanupVoid, 'early')
    await Routine.run(root, cleanupVoid, 'ok')

    await assert.rejects(Routine.run(root, cleanupVoid, 'fail'), e => e === failed)
    assert.deepEqual(trace.splice(0), [5, 'ok', 5, 'last', 'fail', 5])
    await assert.rejects(Routine.run(root, nested, 'cancel'), { name: 'AbortError' })
    assert.deepEqual(trace, ['cancel', 1, 4])
  })

  test(`Vite ${side} preserves nested result values and failure depth through widening`, async t => {
    const { Routine, widenedNestedCount, chooseNestedCount, selectNestedCount } = await buildLoaders(t, side, parallel)
    const root = Routine.createContext()
    const timeout = await Routine.run(root, widenedNestedCount, 0, false)
    assert.equal(timeout.ok, false)
    assert.equal(Routine.isTimeout(timeout.error), true)

    const count = await Routine.run(root, widenedNestedCount, 1000, false)
    assert.deepEqual(count, { ok: true, value: { ok: true, value: 0 } })
    for (const load of [chooseNestedCount, selectNestedCount]) {
      assert.deepEqual(await Routine.run(root, load, false, false), count)
      assert.deepEqual(await Routine.run(root, load, true, false), { ok: true, value: { ok: true, value: undefined } })
      const failed = await Routine.run(root, load, false, true)
      assert.equal(failed.ok, true)
      assert.equal(failed.value.ok, false)
      assert.equal(failed.value.error.message, 'count failed')
    }
  })

  test(`Vite ${side} distinguishes captured failures, group failures and enclosing cancellation`, async t => {
    const {
      Routine,
      competingFailures,
      selectedStamp,
      capturedDeadline,
      captureTimeout,
      emptyResults,
      captureGroup,
      duplicateCount,
      rowResult,
      widenedRow,
      widenedHelper,
      widenedTimeout,
      widenedCount,
      nestedCount,
      chooseRow,
      chooseCount,
      labelFor,
      checkedRow,
    } = await buildLoaders(t, side, parallel)
    const root = Routine.createContext()
    const rows = [{ name: 'one' }, { name: 'two' }]
    assert.equal(duplicateCount(rows, rows[0]), 0)
    assert.equal(await Routine.run(root, selectedStamp, rows), '1970-01-01T00:00:00.001Z')
    assert.equal(await Routine.run(root, capturedDeadline, 0), true)
    assert.equal(await Routine.run(root, capturedDeadline, 1000), false)
    assert.equal(await Routine.run(root, competingFailures), true)
    assert.equal(await Routine.run(root, captureTimeout), true)
    assert.equal(await Routine.run(root, emptyResults), true)
    assert.equal(await Routine.run(root, captureGroup), true)

    const failed = new Error('row failed')
    t.mock.method(globalThis, 'fetch', async url => {
      const key = new URL(url, 'https://test.invalid').searchParams.get('key')
      if (key === 'missing-extra') throw failed
      if (key === 'cancel') root.cancel()
      return Response.json({ name: key })
    })
    assert.deepEqual(await Routine.run(root, rowResult, 'ok'), { ok: true, value: { name: 'ok' } })
    assert.deepEqual(await Routine.run(root, rowResult, 'missing-extra'), { ok: false, error: failed })
    assert.deepEqual(await Routine.run(root, widenedRow, 'ok'), { name: 'ok' })
    assert.equal(await Routine.run(root, widenedRow, 'missing-extra'), null)
    for (const load of [widenedHelper, widenedTimeout, chooseRow]) {
      assert.deepEqual(await Routine.run(root, load, 'ok'), { ok: true, value: { name: 'ok' } })
      assert.deepEqual(await Routine.run(root, load, 'missing-extra'), { ok: false, error: failed })
    }
    assert.deepEqual(await Routine.run(root, chooseRow, ''), { ok: true, value: null })
    assert.deepEqual(await Routine.run(root, chooseCount, false, false), { ok: true, value: 0 })
    assert.deepEqual(await Routine.run(root, chooseCount, true, false), { ok: true, value: undefined })
    const failure = await Routine.run(root, chooseCount, false, true)
    assert.equal(failure.ok, false)
    assert.equal(failure.error.message, 'count failed')
    assert.deepEqual(await Routine.run(root, nestedCount, 1000, false), { ok: true, value: { ok: true, value: 0 } })
    const innerFailure = await Routine.run(root, nestedCount, 1000, true)
    assert.equal(innerFailure.ok, true)
    assert.equal(innerFailure.value.ok, false)
    assert.equal(innerFailure.value.error.message, 'count failed')
    const outerFailure = await Routine.run(root, nestedCount, 0, false)
    assert.equal(outerFailure.ok, false)
    assert.equal(Routine.isTimeout(outerFailure.error), true)
    assert.deepEqual(await Routine.run(root, widenedCount, false), { ok: true, value: 0 })
    const count = await Routine.run(root, widenedCount, true)
    assert.equal(count.ok, false)
    assert.equal(count.error.message, 'count failed')
    await assert.rejects(Routine.run(root, checkedRow, 'missing-extra'), error => error === failed)
    assert.deepEqual(await Routine.run(root, checkedRow, 'ok'), { name: 'ok' })
    assert.equal(await Routine.run(root, labelFor, 'missing'), 'missing:fallback')
    assert.equal(await Routine.run(root, labelFor, 'present'), 'present:present-extra')
    await assert.rejects(Routine.run(root, rowResult, 'cancel'), { name: 'AbortError' })
  })

  test(`Vite ${side} joins parallel loaders and scopes cancellation to the group`, { timeout: 10000 }, async t => {
    const { Routine, pairFor, withFallback, afterFailure, copies } = await buildLoaders(t, side, parallel)
    const parent = Routine.createContext()
    const row = Object.freeze({ name: 'one' })
    const snapshot = Object.freeze({ main: row, rows: Object.freeze([row]) })
    assert.deepEqual(await Routine.run(parent, copies, snapshot), { primary: { name: 'one!' }, label: 'one:2' })

    const other = Routine.createContext()
    const failure = new Error('label failed')
    const signals = new Map()
    const cleanup = []
    const original = Date.prototype.toISOString
    t.mock.method(Date.prototype, 'toISOString', function () {
      cleanup.push(this.getTime())
      return original.call(this)
    })
    const both = Promise.withResolvers()
    const release = Promise.withResolvers()
    t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
      const key = new URL(url, 'https://test.invalid').searchParams.get('key')
      signals.set(key, signal)
      if (key === 'cancel-label') both.resolve()
      if (key === 'cancel' || key === 'cancel-label' || key === 'slow') {
        await new Promise((_, reject) => {
          signal.throwIfAborted()
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
      }
      if (key === 'slow-label' || key === 'missing-extra' || key === 'fail-label') throw failure
      if (key === 'reverse') await release.promise
      if (key === 'reverse-label') setImmediate(release.resolve)
      return Response.json({ name: key })
    })
    const pending = Routine.run(other, pairFor, 'cancel')
    await both.promise
    const result = await Routine.run(parent, pairFor, 'reverse')

    assert.deepEqual(result, { primary: { name: 'reverse' }, label: 'reverse-label' })
    assert.deepEqual(Object.keys(result), ['primary', 'label'])
    assert.equal(signals.get('reverse'), signals.get('reverse-label'))
    assert.equal(signals.get('reverse').aborted, true)
    assert.equal(signals.get('cancel').aborted, false)

    other.cancel()
    await assert.rejects(pending, { name: 'AbortError' })
    assert.deepEqual(cleanup, [6])
    await assert.rejects(Routine.run(parent, pairFor, 'slow'), Routine.isParallelError)
    assert.deepEqual(cleanup, [6, 6])
    assert.equal(parent.cancelled, false)
    assert.equal(await Routine.run(parent, withFallback, 'missing'), 'missing:fallback')
    assert.notEqual(signals.get('missing'), signals.get('missing-extra'))
    assert.equal(await Routine.run(parent, withFallback, 'present'), 'present:present-extra')
    assert.equal(await Routine.run(parent, afterFailure, 'fail'), 'backup')
    assert.equal(signals.get('backup').aborted, false)
    assert.equal(await Routine.run(parent, afterFailure, 'present'), 'ok')
  })

  test(`Vite ${side} checks deadlines at callback exit and before dispatch, excluding later sibling work`, async t => {
    const { Routine, afterComputation, timedFirst, timedLast, lateCleanup } = await buildLoaders(t, side, timers)
    t.mock.timers.enable({ apis: ['setTimeout'] })
    let now = 100
    t.mock.method(performance, 'now', () => now)
    t.mock.method(Date.prototype, 'toISOString', () => {
      now += 11
      return 'late'
    })
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ name: 'late' }))

    for (const load of [timedFirst, timedLast, lateCleanup]) {
      assert.equal(await Routine.run(Routine.createContext(), load), true)
    }
    await assert.rejects(Routine.run(Routine.createContext(), afterComputation), { name: 'TimeoutError' })
    assert.equal(fetch.mock.callCount(), 0)
  })

  test(`Vite ${side} checks the deadline between query encoding and dispatch`, async t => {
    const { Routine, bounded } = await buildLoaders(t, side, timers)
    t.mock.timers.enable({ apis: ['setTimeout'] })
    let now = 100
    t.mock.method(performance, 'now', () => now)
    const encode = URLSearchParams.prototype.toString
    t.mock.method(URLSearchParams.prototype, 'toString', function () {
      if (this.get('key') === 'slow') now += 11
      return encode.call(this)
    })
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ name: 'ok' }))
    const root = Routine.createContext()

    assert.equal(await Routine.run(root, bounded, 10, 'slow'), null)
    assert.equal(fetch.mock.callCount(), 0)
    assert.deepEqual(await Routine.run(root, bounded, 10, 'fast'), { name: 'ok' })
    assert.equal(fetch.mock.callCount(), 1)
  })

  test(`Vite ${side} propagates deadlines through sleeps, queries and parallel groups`, async t => {
    const { Routine, delay, timedDelay, bounded, partial, groupDeadline } = await buildLoaders(t, side, timers)
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const root = Routine.createContext()
    const failure = new Error('original failure')
    const trace = []
    const original = Date.prototype.toISOString
    t.mock.method(Date.prototype, 'toISOString', function () {
      trace.push(this.getTime())
      return original.call(this)
    })
    t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
      const key = new URL(url, 'https://test.invalid').searchParams.get('key')
      trace.push(key)
      if (key === 'fail') throw failure
      if (key === 'blocked') {
        return new Promise((_, reject) => {
          signal.throwIfAborted()
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
      }

      return Response.json({ name: key })
    })

    await assert.rejects(Routine.run(root, delay, 0.5), RangeError)
    const completed = Routine.run(root, timedDelay, 5)
    t.mock.timers.tick(5)
    assert.equal(await completed, undefined)

    const expired = Routine.run(root, timedDelay, 100)
    t.mock.timers.tick(20)
    await assert.rejects(expired, { name: 'TimeoutError' })

    const group = Routine.run(root, groupDeadline)
    t.mock.timers.tick(10)
    await assert.rejects(group, { name: 'TimeoutError' })

    for (const [ms, expected] of [
      [10, 'main:fallback'],
      [75, 'main:extra'],
    ]) {
      const pending = Routine.run(root, partial, ms)
      const first = Math.min(ms, 50)
      t.mock.timers.tick(first)
      await new Promise(resolve => setImmediate(resolve))
      t.mock.timers.tick(ms + 5 - first)
      assert.equal(await pending, expected)
    }

    assert.equal(await Routine.run(root, bounded, 0, 'never'), null)
    assert.deepEqual(trace, [])
    const blocked = Routine.run(root, bounded, 10, 'blocked')
    t.mock.timers.tick(10)

    assert.equal(await blocked, null)
    assert.deepEqual(trace, ['blocked', 7])
    assert.deepEqual(await Routine.run(root, bounded, 10, 'ok'), { name: 'ok' })
    await assert.rejects(Routine.run(root, bounded, 10, 'fail'), error => error === failure)

    const cancelled = Routine.run(root, bounded, 10, 'blocked')
    root.cancel()

    await assert.rejects(cancelled, { name: 'AbortError' })
    assert.deepEqual(trace, ['blocked', 7, 'ok', 'fail', 'blocked', 7])
  })

  test(`Vite ${side} rejects an unawaited call before bundling`, async t => {
    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: "import './load.go'",
        'load.go.ts': sequential.replace('await read(key)', 'read(key)'),
      }),
      /Immediately await read/,
    )
  })
}

test('Pinia actions and their dependencies only reach the browser bundle', async t => {
  const store = `import { defineStore } from 'pinia'
    import { ref } from 'vue'
    import { track } from '../events.client'
    export const useDemoStore = defineStore('demo', () => {
      const n = ref(1)
      const add = $clientOnly(() => { n.value++; track(n.value) })
      return { add, n }
    })`
  const files = { 'stores/demo.go.ts': store }
  const entry = "export { useDemoStore } from './stores/demo.go'"
  const server = await bundle(t, 'server', { ...files, 'entry-server.ts': entry })

  assert.match(server, /defineStore/)
  assert.doesNotMatch(server, /add|track|events\.client/)
  const client = await bundle(t, 'client', {
    ...files,
    'entry-client.ts': entry,
    'events.client.ts': "export function track(n: number) { console.log('track-event', n) }",
  })

  assert.doesNotMatch(client, /\$clientOnly/)
  assert.match(client, /track-event/)

  for (const side of ['server', 'client']) {
    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: "import './demo.go'",
        'demo.go.ts': store,
      }),
      /src\/stores/,
    )
    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: entry,
        'stores/demo.go.ts': `import { defineStore } from 'pinia'
        export const useDemoStore = defineStore('demo', { state: () => ({ n: 1 }) })`,
      }),
      /Only Pinia Setup Stores/,
    )
    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: entry,
        'stores/demo.go.ts': store.replace('ref(1)', 'ref(add())'),
      }),
      /Browser-only action add/,
    )

    const duplicate =
      "import { defineStore } from 'pinia'; import { ref } from 'vue'; export const useOther = defineStore('demo', () => { const n = ref(0); return { n } })"

    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: "import './stores/first.go'; import './stores/second.go'",
        'stores/first.go.ts': duplicate,
        'stores/second.go.ts': duplicate,
      }),
      /Duplicate Pinia store ID demo/,
    )
    await assert.rejects(
      bundle(t, side, {
        [`entry-${side}.ts`]: entry,
        'stores/demo.go.ts': store.replace('$clientOnly(() => { n.value++; track(n.value) })', '() => n.value++'),
      }),
      /Wrap browser actions/,
    )
  }
})

for (const side of ['server', 'client']) {
  test(`Vite ${side} finishes query cleanup before guard cleanup and retries on a new navigation`, async t => {
    const parent = join(import.meta.dirname, '../../dashboard/platform')
    const code = await bundle(
      t,
      side,
      {
        [`entry-${side}.ts`]: `import {createPinia} from 'pinia'
   import {colada} from '@go-ssr/platform-vue/colada'
   import {Routine} from '@go-ssr/runtime/async'
   import rule from './middleware/load.go'
   const pinia=createPinia()
   const queries=colada(pinia)
   export const snapshot=queries.snapshot
   export const start=()=>{
     const ctx=Routine.createContext({app:{pinia}})
     return {pending:Routine.run(ctx,rule),cancel:ctx.cancel}
   }`,
        'middleware/load.go.ts': `import {defineRouteMiddleware} from '@go-ssr/runtime/router'
   import {useQueryCache} from '@pinia/colada'
   import {example} from '../queries.go'
   import {formatUTC as mark} from '@go-ssr/runtime/format'
   export default defineRouteMiddleware(async()=>{
     const cache=useQueryCache()
     const entry=cache.ensure(example())
     try {
       const result=await cache.refresh(entry)
       return result.data===42
     } finally {
       mark(2)
     }
   })`,
        'queries.go.ts': `import {Routine} from '@go-ssr/runtime/async'
   import {defineQueryOptions} from '@pinia/colada'
   import {formatUTC as mark} from '@go-ssr/runtime/format'
   const wait=async()=>{
     await Routine.sleep(10)
     return 42
   }
   const load=async()=>{
     try {
       return await wait()
     } finally {
       mark(1)
     }
   }
   export const example=defineQueryOptions(()=>({key:['example'],query:()=>load()}))`,
      },
      parent,
    )
    const dir = mkdtempSync(join(parent, '.routine-'))
    t.after(() => rmSync(dir, { force: true, recursive: true }))
    const file = join(dir, 'middleware.mjs')
    writeFileSync(file, code)
    const { start, snapshot } = await import(pathToFileURL(file))
    const cleanup = []
    const format = Date.prototype.toISOString
    t.mock.method(Date.prototype, 'toISOString', function () {
      cleanup.push(this.getTime())
      return format.call(this)
    })

    const { pending, cancel } = start()
    cancel()
    await assert.rejects(pending, { name: 'AbortError' })
    assert.deepEqual(cleanup.splice(0), [1, 2])
    assert.deepEqual(snapshot(), [])
    assert.equal(await start().pending, true)
    assert.deepEqual(cleanup, [1, 2])
    assert.deepEqual(
      snapshot().map(({ data, key }) => ({ data, key })),
      [{ data: 42, key: ['example'] }],
    )
  })
}

test('ErrorBoundary builds with the linked runtime in both Vue targets', async t => {
  const page = `<script setup lang="ts">
    import ErrorBoundary from '@go-ssr/runtime/ErrorBoundary.go.vue'
  </script><template><ErrorBoundary><p>content</p>
    <template #error="{ error, clearBoundaryError }">
      <button @click="clearBoundaryError">Try again: {{ error.message }}</button>
    </template>
  </ErrorBoundary></template>`

  for (const side of ['server', 'client']) {
    const code = await bundle(t, side, {
      [`entry-${side}.ts`]: "export { default } from './Page.go.vue'",
      'Page.go.vue': page,
    })
    assert.match(code, /Try again:/)
    assert.match(code, /useErrorBoundary/)
  }
})
