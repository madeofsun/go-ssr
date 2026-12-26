import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compile as compileShared } from '@go-ssr/compiler'
import { compile } from '@go-ssr/compiler-vue'

const source = readFileSync(new URL('../../../tests/fixtures/sequential.go.ts', import.meta.url), 'utf8')

const generate = (module, setup = '') => {
  return compile({
    packageName: 'example',
    modules: { 'load.go.ts': module },
    components: {
      Page: {
        filename: 'Page.go.vue',
        source: `<script setup lang="ts">${setup}</script><template><p>Demo</p></template>`,
      },
    },
  })
}

test('async setup only awaits typed, imported public loader results', () => {
  const load = setup => generate(source, "import { resolveName, ping } from './load.go'; " + setup)
  assert.match(load("const name = await resolveName('key')"), /ssr.Await/)
  assert.throws(() => load("const name = resolveName('key')"), /Immediately await/)
  assert.throws(() => load('const name = await resolveName(1)'), /Expected string/)
  assert.throws(() => load('const name = await ping()'), /public JSON data/)
  assert.throws(() => load('const name = await missing()'), /directly imported/)
  assert.throws(() => load('const name = await resolveName()'), /loader arguments/)
})

test('routine results cannot publish opaque errors into setup data', () => {
  const module = source + '\nexport const attempt = async () => await Task.result(read("key"))'
  assert.throws(
    () => generate(module, "import { attempt } from './load.go'; const data = await attempt()"),
    /public JSON data/,
  )
})

test('async setup requires a Suspense boundary on the exported render path', () => {
  const page = template =>
    compile({
      packageName: 'example',
      modules: { 'load.go.ts': source },
      components: {
        App: {
          filename: 'App.go.vue',
          exported: true,
          source: `<script setup lang="ts">import Child from './Child.go.vue'</script><template>${template}</template>`,
        },
        Child: {
          filename: 'Child.go.vue',
          source: `<script setup lang="ts">import { check } from './load.go'; const stopped = await check()</script><template>{{ stopped }}</template>`,
        },
      },
    })

  assert.throws(() => page('<Child/>'), /Suspense/)
  assert.match(page('<Suspense><Child/></Suspense>'), /ssr.Await/)
})

test('shared loaders compile identically through the standalone and Vue compilers', () => {
  const options = { packageName: 'example', modules: { 'load.go.ts': source } }
  assert.equal(compile(options), compileShared(options).replace('@go-ssr/compiler.', '@go-ssr/compiler-vue.'))
})
