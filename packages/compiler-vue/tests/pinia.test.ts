import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'

const counter = `import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { record } from '../utils/track.client'
export const useCounterStore = defineStore('counter', () => {
  const count = ref(2)
  const label = ref('<start>')
  const doubled = computed(() => count.value * 2)
  const increment = $clientOnly(() => { count.value++; record(count.value) })
  return { count, label, doubled, increment }
})`

const generate = (script, template = '<div/>', source = counter, modules = {}) => {
  return compile({
    packageName: 'main',
    modules: { 'src/stores/counter.go.ts': source, ...modules },
    components: {
      App: {
        filename: 'src/App.go.vue',
        exported: true,
        source: `<script setup lang="ts">
        import { useCounterStore as useCounter } from './stores/counter.go'
        ${script}
      </script><template>${template}</template>`,
      },
    },
  })
}

test('direct access, aliased store refs and getters use the same per-render state', t => {
  const code = generate(
    `
    import { storeToRefs as refs } from 'pinia'
    import { computed } from 'vue'
    const a = useCounter()
    const b = useCounter()
    const { count: quantity, doubled } = refs(b)
    const total = computed(() => quantity.value + a.doubled)
  `,
    '<button @click="a.increment()">{{ a.label }} {{ quantity }} {{ doubled }} {{ total }}</button>',
  )

  assert.match(code, /github\.com\/madeofsun\/go-ssr\/go-forks\/pinia/)
  assert.doesNotMatch(code, /increment|track\.client|record\(/)
  const dir = mkdtempSync(join(tmpdir(), 'vue-pinia-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'main.go')
  writeFileSync(file, code)
  const runner = join(dir, 'run.go')
  writeFileSync(
    runner,
    `package main
    import "fmt"
    import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
    func main() {
      var a, b ssr.Buffer
      SeedCounterStore(&a.Pinia, &CounterStoreState{Count: 7, Label: "<new>"})
      RenderApp(&a)
      RenderApp(&b)
      fmt.Print(a.String(), b.String())
    }`,
  )

  assert.equal(
    execFileSync('go', ['run', file, runner], { encoding: 'utf8' }),
    '<button>&lt;new&gt; 7 14 21</button><button>&lt;start&gt; 2 4 6</button>',
  )
})

test('a store can import a record from a later module and narrow a nullable field', () => {
  const code = generate(
    'const store = useCounter()',
    '<p>{{ store.title }}</p>',
    `
    import type { Book } from '../core/model.go'
    import { defineStore as define } from 'pinia'
    import { ref as cell, computed as derive } from 'vue'
    export const useCounterStore = define('reading', () => {
      const book = cell<Book | null>(null)
      const names = cell<string[]>([])
      const title = derive(() => book.value ? book.value.title : 'Choose')
      return { book, names, title }
    })
  `,
    {
      'src/core/model.go.ts': `
    export type Book = { title: string }
  `,
    },
  )

  assert.match(code, /Names\s+\[\]string/)
  assert.match(code, /state.Book != nil/)
})

test('a store can declare a local record type alongside its factory', () => {
  const code = generate(
    'const store = useCounter()',
    '<p>{{ store.book?.title }}</p>',
    `import { defineStore } from 'pinia'
    import { ref } from 'vue'
    type Book = { title: string }
    export const useCounterStore = defineStore('reading', () => {
      const book = ref<Book | null>(null)
      return { book }
    })`,
  )

  assert.match(code, /Book\s+\*localBook/)
})

test('store IDs must be unique across the compiled app', () => {
  assert.throws(
    () =>
      generate('', '<div/>', counter, {
        'src/stores/another.go.ts': counter.replace('useCounterStore', 'useOtherStore'),
      }),
    /another\.go\.ts:4:\d+: Duplicate Pinia store ID counter/,
  )
})

test('store definitions belong under src/stores', () => {
  assert.throws(() => compile({ packageName: 'demo', modules: { 'src/core/counter.go.ts': counter } }), /src\/stores/)
})

for (const [label, change, error] of [
  ['a dynamic ID', ["'counter'", 'id'], /literal Pinia store ID/],
  ['a prototype ID', ["'counter'", "'constructor'"], /literal Pinia store ID/],
  [
    'an action without the marker',
    ['$clientOnly(() => { count.value++; record(count.value) })', '() => count.value++'],
    /Wrap browser actions/,
  ],
  ['a mutation in a getter', ['count.value * 2', 'count.value++'], /read-only/],
  ['a browser-only dependency in state', ['ref(2)', 'ref(record(1))'], /cannot import client-only/],
  ['an async getter', ['computed(()', 'computed(async ()'], /synchronous/],
  ['a browser action in a getter', ['count.value * 2', 'increment()'], /Browser-only action increment/],
  ['a shadowed Vue import', ['const label = ref', 'const ref = ref'], /shadows imported ref/],
  ['a hidden ref', ['{ count, label,', '{ count,'], /Missing label/],
  ['a dynamic key', ['{ count, label,', '{ [count]: count, label,'], /shorthand/],
  ['an alias', ['{ count, label,', '{ quantity: count, label,'], /shorthand/],
  ['a computed cycle', ['count.value * 2', 'doubled.value * 2'], /Unknown identifier/],
]) {
  test(`reject ${label}`, () => {
    assert.throws(() => generate('', '<div/>', counter.replace(...change)), error)
  })
}

for (const [script, error] of [
  ['const count = store.unknown', /Unknown Pinia/],
  ['const count = store.increment', /Actions are browser-only/],
  ['const value = store.increment()', /cannot verify/],
  ['const value = store', /named Pinia state/],
  ['const value = useCounter(1)', /active store/],
  ['const { count } = store', /Destructuring is unsupported/],
  ['const value = store.count++', /read-only/],
  ["import { storeToRefs } from 'pinia'; const { ...rest } = storeToRefs(store)", /explicit storeToRefs/],
  ["import { storeToRefs } from 'pinia'; const { doubled } = storeToRefs(store); const x = doubled", /doubled.value/],
]) {
  test(`reject unsafe store access in setup: ${script}`, () => {
    assert.throws(() => generate('const store = useCounter()\n' + script), error)
  })
}

test('Option Stores fail with a migration hint', () => {
  assert.throws(
    () =>
      generate(
        '',
        '<div/>',
        `import { defineStore } from 'pinia'
    export const useCounterStore = defineStore('old', { state: () => ({ count: 0 }) })`,
      ),
    /Only Pinia Setup Stores.*\n.*\n.*\nhelp .*ref and computed/,
  )
})

const loaders = {
  'src/core/load.go.ts': `
  export type Result = { count: number; label: string }
  export async function load(n: number): Promise<Result | null> {
    if (n < 0) return null
    return { count: n, label: 'ready' }
  }
  export async function twice(n: number) { return n * 2 }
`,
}

const withInitializer = (action, script = 'const store = useCounter()') => {
  const source = `import { load, twice } from '../core/load.go'
    import { defineStore } from 'pinia'
    import { ref, computed } from 'vue'
    export const useCounterStore = defineStore('counter', () => {
      const count = ref(0)
      const label = ref('waiting')
      const double = computed(() => count.value * 2)
      const next = computed(() => double.value + 1)
      ${action}
      return { count, initialize, label, double, next }
    })`
  return generate(script, '<p>{{ store.label }} {{ store.count }} {{ store.next }}</p>', source, loaders)
}

const initialized = (body, script?) => withInitializer(`const initialize = async (n: number) => { ${body} }`, script)

test('const and declared store initializers generate the same Go', () => {
  const body = 'count.value = await twice(n)'
  assert.equal(initialized(body), withInitializer(`async function initialize(n: number) { ${body} }`))
})

test('a store initializer needs a block body', () => {
  assert.throws(() => withInitializer('const initialize = async (n: number) => await twice(n)'), /Await one imported/)
})

test('an async action stages multiple refs, rejects invalid data, and initializes before first use', t => {
  const code = initialized(`
    const data = await load(n)
    if (!data) return false
    count.value = data.count
    label.value = data.label
    return true
  `)
  const dir = mkdtempSync(join(tmpdir(), 'pinia-init-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'store.go')
  const runner = join(dir, 'main.go')
  writeFileSync(file, code)
  writeFileSync(
    runner,
    `package main
    import "context"
    import "fmt"
    import "github.com/madeofsun/go-ssr/go-forks/pinia"
    import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
    func main() {
      var out ssr.Buffer
      ctx := context.Background()
      if _, err := InitializeCounterStore(ctx, nil, &out.Pinia, -1); err != pinia.ErrRejected { panic("expected rejection") }
      if _, err := InitializeCounterStore(ctx, nil, &out.Pinia, 6); err != nil { panic(err) }
      RenderApp(&out)
      if _, err := InitializeCounterStore(ctx, nil, &out.Pinia, 7); err != pinia.ErrStarted { panic("late write") }
      fmt.Print(out.String())
    }`,
  )

  assert.equal(execFileSync('go', ['run', file, runner], { encoding: 'utf8' }), '<p>ready 6 13</p>')
})

test('direct await writes a typed value to a single ref', () => {
  const code = initialized('count.value = await twice(n)')
  assert.match(code, /Twice\(ctx, client, argN\)/)
  assert.match(code, /draft.Count = result/)
})

for (const [body, problem] of [
  ['const twice = await twice(n); count.value = twice', /shadows imported twice/],
  ['count.value = twice(n)', /Await one imported/],
  ['count.value = await load(n)', /Expected float64/],
  ['count.value = await twice(n); label.value = "late"', /Await one imported/],
  ['const x = await twice(n); count.value = x; count.value = x', /Initialize each/],
  ['const x = await twice(n); double.value = x', /Initialize each/],
  ['const x = await twice(n); count.value = await twice(x)', /Await one imported/],
  ['const x = await load(n); count.value = x.count', /Unknown field/],
  ['const x = await twice(n); n = x', /Initialize each/],
  ['const x = await twice(n); count.value = n', /Await one imported/],
]) {
  test(`reject unsafe initialization: ${body}`, () => assert.throws(() => initialized(body), problem))
}

test('components cannot invoke initialize during rendering', () => {
  assert.throws(
    () =>
      initialized('count.value = await twice(n)', 'const store = useCounter(); const data = await store.initialize(1)'),
    /directly imported shared loader/,
  )
})
