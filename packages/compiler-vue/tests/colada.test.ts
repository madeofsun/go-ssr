import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'

const queries = `import { defineQueryOptions as options } from '@pinia/colada'
export type Params = { name: string }
export const load = async (input: Params):Promise<string> => {
 if(input.name==='') throw Error('missing name')
 return input.name
}
export const greeting = options((params: Params) => ({
 key:['hello',params.name], query:()=>load(params), staleTime:30000,
}))`
const queryImports = `import { useQuery as read } from '@pinia/colada'
import { greeting as message } from './queries.go'`
const setup = `${queryImports}
const { data: text }=read(message({ name:'world' }))`

const generate = (source = queries, script = setup) =>
  compile({
    packageName: 'main',
    modules: { 'src/queries.go.ts': source },
    components: {
      App: {
        filename: 'src/App.go.vue',
        exported: true,
        source: '<script setup lang="ts">' + script + '</script><template><p>{{ text }}</p></template>',
      },
    },
  })

test('setup consumes a shared query without a second setup-data copy', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vue-colada-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'render.go')
  const runner = join(dir, 'main.go')
  writeFileSync(file, generate())
  writeFileSync(
    runner,
    `package main
 import ("context"; "fmt"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
 func main(){
 var out ssr.Buffer
 out.SetRequest(context.Background(),nil)
 RenderApp(&out)
 RenderApp(&out)
 fmt.Print(out.String(),len(out.QueryCache().Snapshot()),len(out.SetupData()))
 }`,
  )
  assert.equal(execFileSync('go', ['run', file, runner], { encoding: 'utf8' }), '<p>world</p><p>world</p>1 0')
})

test('a reactive options getter reads the current props during Go rendering', () => {
  const script = `${queryImports}
    const props = defineProps<{ name: string }>()
    const { data: text } = read(() => message({ name: props.name }))`

  const code = generate(queries, script)

  assert.equal(code, generate(queries, script.replace('() => message', 'message')))
})

for (const getter of ['async () => message()', 'value => message(value)', '() => { return message() }']) {
  test('reject unsupported query options getter ' + getter, () => {
    const script = `${queryImports}
      const { data: text } = read(${getter})`

    assert.throws(() => generate(queries, script), /synchronous.*getter/)
  })
}

for (const [before, after, reason] of [
  ["'hello',params.name", '123', /Expected string/],
  ["'hello',params.name", '', /nonempty array/],
  ['30000', '-1', /milliseconds/],
  ['staleTime:30000', 'enabled:true', /only key/],
  ['load(params)', 'unknown(params)', /typed loader/],
  ['()=>load', 'async ()=>load', /query: /],
  ['load(params)', 'load()', /Expected 1 argument/],
] as const) {
  test('reject invalid shared options ' + after, () => {
    assert.throws(() => generate(queries.replace(before, after)), reason)
  })
}
test('reject unsupported query result bindings', () => {
  assert.throws(
    () => generate(queries, setup.replace('data: text', 'refetch: text')),
    /Destructure data, status, error/,
  )
})
test('cold setup can guard a pending record before dereferencing data', () => {
  const source = queries.replace('Promise<string>', 'Promise<Params>').replace('return input.name', 'return input')
  const code = compile({
    packageName: 'main',
    modules: { 'src/queries.go.ts': source },
    components: {
      App: {
        filename: 'src/App.go.vue',
        exported: true,
        source: '<script setup lang="ts">' + setup + '</script><template><p v-if="text">{{text.name}}</p></template>',
      },
    },
  })
  assert.match(code, /vText != nil/)
  assert.match(code, /vText.Name/)
})

const suspenseSetup = `${queryImports.replace("useQuery as read } from '@pinia/colada'", "useSuspenseQuery as read } from '@go-ssr/platform-vue/colada'")}
const { data: text, status, error, asyncStatus, isLoading, isPending } = await read(() => message({ name:'world' }))`

test('an awaited shared query requires Suspense', () => {
  assert.throws(() => generate(queries, suspenseSetup), /Wrap async setup in a <Suspense> ancestor/)
  assert.throws(() => generate(queries, suspenseSetup.replace('await read', 'read')), /Await useSuspenseQuery/)
})
