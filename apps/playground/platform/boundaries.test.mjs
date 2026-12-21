import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { vueGoBoundaries } from '@vue-go/compiler-vue'

async function bundle(t, side, files) {
  // Keep the temporary Vite app under the playground so its Vue runtime resolves.
  const root = mkdtempSync(join(import.meta.dirname, '.vue-boundary-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src'))
  for (const [file, source] of Object.entries(files)) writeFileSync(join(root, 'src', file), source)
  const entry = join(root, 'src', 'entry-' + side + '.ts')
  const boundaries = vueGoBoundaries()
  const result = await build({
    configFile: false, root, logLevel: 'silent',
    plugins: [boundaries, vue({ features: { componentIdGenerator: boundaries.api.componentIdGenerator } })],
    build: { ssr: side === 'server' ? entry : false, write: false, minify: false,
      rolldownOptions: { input: entry } },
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
    import ClientOnly from '@vue-go/runtime/ClientOnly.vue'
    import Editor from './Missing.client.vue'
  </script>
  <template><ClientOnly>
    <Editor title="client-marker" />
    <template #fallback><p>server-placeholder</p></template>
  </ClientOnly></template>`
  const inputs = { 'entry-server.ts': "export { default } from './Page.go.vue'", 'Page.go.vue': page }
  const code = await bundle(t, 'server', inputs)
  assert.match(code, /server-placeholder/)
  assert.doesNotMatch(code, /Missing\.client|client-marker/)
  await assert.rejects(bundle(t, 'server', {
    ...inputs, 'Page.go.vue': page.replace('<p>server-placeholder</p>', '<Editor/>'),
  }), /only appear as a component inside/)
})

test('ordinary shared TS can use JS libraries and Vite syntax without a Go pairing', async t => {
  const code = await bundle(t, 'client', { ...files,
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
  ["export const load = (p: string) => import(p)", /literal module path/],
]) {
  test(`native TS rejects ${source} in Vite`, async t => {
    await assert.rejects(bundle(t, 'client', { ...files,
      'entry-client.ts': "import './shared.go'", 'shared.go.ts': source,
    }), error)
  })
}

for (const [side, file, source, error] of [
  ['client', 'common.ts', "export * from './private.server'", /common.ts:1:1: shared code cannot import server-only/],
  ['server', 'common.ts', "import './ui.client'", /shared code cannot import client-only/],
  ['client', 'ui.client.ts', "import('./private.server?raw')", /client code cannot import server-only/],
  ['server', 'private.server.ts', "import type { Foo } from './ui.client'", /server code cannot import client-only/],
  ['client', 'ui.client.ts', "import 'node:fs'", /client code cannot import server-only/],
]) {
  test(`reject ${side} build with ${source}`, async t => {
    await assert.rejects(bundle(t, side, { ...files, [file]: source }), error)
  })
}
