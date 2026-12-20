import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from './index.mjs'

function generate(script, template = '<div/>', modules = {}) {
  const source = `<script setup lang="ts">\n${script}\n</script><template>${template}</template>`
  return compile({ packageName: 'main', modules, components: { List: { filename: 'List.go.vue', source } } })
}

function render(t, go, calls, extraImports = '') {
  const dir = mkdtempSync(join(tmpdir(), 'vue-setup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'main.go')
  const generated = join(dir, 'list.go')
  writeFileSync(generated, go)
  writeFileSync(file, `package main
    import "fmt"
    import "vue-go-ssr/go/ssr"
    ${extraImports}
    func main() {
      var out ssr.Buffer
      ${calls}
      fmt.Print(out.String())
    }`)
  return execFileSync('sh', ['scripts/go.sh', 'run', file, generated], { encoding: 'utf8' })
}

test('setup values are per render, refs unwrap in templates and computed values can depend on each other', t => {
  const go = generate(`
    import { ref, computed } from 'vue'
    interface Props { readonly heading: string; readonly amount: number }
    const input = defineProps<Props>()
    const multiplier = ref<number>(2)
    const total = computed(() => input.amount * multiplier.value)
    const format = (amount: number) => \`Total: \${amount}\`
    const label = computed(() => format(total.value))
    function title(prefix: string): string { return prefix + input.heading }
  `, '<p>{{ title("List ") }} / {{ label }} / {{ multiplier }}</p>')
  assert.equal(render(t, go, `
    renderList(&out, &ListProps{Heading: "<one>", Amount: 1.25})
    renderList(&out, &ListProps{Heading: "two", Amount: 0})
  `), '<p>List &lt;one&gt; / Total: 2.5 / 2</p><p>List two / Total: 0 / 2</p>')
})

test('typed ref arrays initialize checkbox groups and multi-selects', t => {
  const go = generate(`
    import { ref } from 'vue'
    const empty = ref<string[]>([])
    const selected = ref([1, 3])
  `, `<div><input type="checkbox" v-model="empty" value="other"><select multiple v-model="selected"><option value="1"/><option value="2"/></select></div>`)
  assert.equal(render(t, go, 'renderList(&out)'),
    '<div><input type="checkbox" value="other"><select multiple><option value="1" selected></option><option value="2"></option></select></div>')
})

test('imported helper filters only when enabled and leaves the input unchanged', t => {
  const go = generate(`
    import { ref as makeRef, computed } from 'vue'
    import { select as visible, type Data } from './items.go'
    const props = defineProps<Data>()
    const active = makeRef(props.onlyActive)
    const rows = computed(() => visible(props.entries, active.value))
  `, '<ul><li v-for="row in rows">{{ row.title }}</li></ul>', {
    'items.go.ts': `
      export interface Entry { readonly title: string; readonly active: boolean }
      export interface Data { readonly entries: readonly Entry[]; readonly onlyActive: boolean }
      export const select = (items: readonly Entry[], enabled: boolean): readonly Entry[] => {
        if (!enabled) return items
        return items.filter(item => item.active)
      }`,
  })
  assert.equal(render(t, go, `
    items := []Entry{{"a", false}, {"b", true}}
    renderList(&out, &Data{items, true})
    renderList(&out, &Data{items, false})
  `), '<ul><!--[--><li>b</li><!--]--></ul><ul><!--[--><li>a</li><li>b</li><!--]--></ul>')
})

test('a local parameter shadows the global undefined value', t => {
  const go = generate(`
    function label(undefined: string | undefined) { return undefined ?? "fallback" }
  `, '<p>{{ label("known") }} {{ label(undefined) }}</p>')
  assert.equal(render(t, go, 'renderList(&out)'), '<p>known fallback</p>')
})

test('typed nullish initializers and paired formatters work in setup and shared functions', t => {
  const go = generate(`
    import { ref } from 'vue'
    import { formatUTC as utc } from '@vue-go/runtime/format'
    import { price } from './prices.go'
    const discount = ref<number | undefined>(undefined)
    const expired: boolean | undefined = undefined
    const when = utc(0)
  `, '<p>{{ when }} {{ price(discount) }} {{ expired === undefined }} {{ price(1.25) }}</p>', {
    'prices.go.ts': `
      import { formatFixed } from '@vue-go/runtime/format'
      export function price(n: number | undefined): string {
        return formatFixed(n ?? 0, 1)
      }`,
  })
  assert.equal(render(t, go, 'renderList(&out)'), '<p>1970-01-01T00:00:00.000Z 0.0 true 1.3</p>')
})

test('scalar records are plain Go structs with fresh decoding at the boundary', t => {
  const go = generate('defineProps<{label:string; count?:number; enabled?:boolean}>()',
    '<p>{{ label }} {{ count ?? 3 }} {{ enabled ?? false }}</p>')
  assert.doesNotMatch(go, /Unmarshal|MarshalJSON|"encoding\/json"|"fmt"|"bytes"/)
  assert.equal(render(t, go, `
    var props ListProps
    for _, input := range []string{\`{"label":"first","count":0,"enabled":true}\`, \`{}\`} {
      if err := ssr.UnmarshalFresh([]byte(input), &props); err != nil { panic(err) }
      renderList(&out, &props)
    }
  `), '<p>first 0 true</p><p> 3 false</p>')
})

test('pointers preserve missing, empty and nullable fields across JSON round trips', t => {
  const go = generate(`
    interface Category { name: string }
    defineProps<{
      category?: Category
      selected: Category | null
      books?: readonly Category[]
      labels?: string[]
      enabled?: boolean
      rating?: number
    }>()
  `)
  assert.doesNotMatch(go, /ssr\.(Optional\[|Field|DecodeRecord)|jsonFields/)
  assert.doesNotMatch(go, /func \(v \*ListCategory\) Unmarshal/)
  const html = render(t, go, `
    var props ListProps
    for _, input := range []string{
      \`{"category":{"name":"x","private":true},"books":[],"labels":[],"enabled":false,"rating":0}\`,
      \`{"selected":{"name":"y"},"books":[{"name":"b"}],"labels":["null"]}\`,
      \`{"category":null,"rating":null,"enabled":null}\`,
      \`{}\`,
    } {
      if err := json.Unmarshal([]byte(input), &props); err != nil { panic(err) }
      data, err := json.Marshal(props)
      if err != nil { panic(err) }
      fmt.Println(string(data))
    }
    for _, input := range []string{\`{"books":null}\`, \`{"books":[null]}\`, \`{"labels":[null]}\`} {
      if json.Unmarshal([]byte(input), &props) == nil { panic(input) }
    }
    var books []ListCategory
    data, err := json.Marshal(ListProps{Books: &books})
    if err != nil { panic(err) }
    fmt.Println(string(data))
  `, 'import "encoding/json"')
  assert.deepEqual(html.trim().split('\n').map(line => JSON.parse(line)), [
    { category: { name: 'x' }, selected: null, books: [], labels: [], enabled: false, rating: 0 },
    { selected: { name: 'y' }, books: [{ name: 'b' }], labels: ['null'] },
    { selected: null }, { selected: null }, { selected: null, books: [] },
  ])
})

const widgets = `
  import ClientOnly from '@vue-go/runtime/ClientOnly.vue'
  import Editor from './TextEditor.client.vue'
`

test('ClientOnly compiles just the local fallback, with or without a default slot template', t => {
  const go = generate(widgets + 'defineProps<{label:string}>()', `
    <div><ClientOnly>
      <Editor :value="label.toUpperCase()" @input="save($event)" />
      <template #fallback><b>{{ label }}</b></template>
    </ClientOnly><ClientOnly><template #default><Editor /></template></ClientOnly></div>`)
  assert.doesNotMatch(go, /Editor|save|toUpperCase/)
  assert.equal(render(t, go, 'renderList(&out, &ListProps{Label:"a&b"})'),
    '<div><!--[--><b>a&amp;b</b><!--]--><!--[--><!--]--></div>')
})

for (const [extra, html, failure] of [
  ['', '<Editor/>', /only appear/],
  ['', '<ClientOnly><Editor/><template #fallback><Editor/></template></ClientOnly>', /only appear/],
  ['', '<ClientOnly><Editor/></ClientOnly><button @click="run(Editor)"/>', /only appear/],
  ['const alias = Editor', '<ClientOnly><Editor/></ClientOnly>', /only appear/],
  ['', '<ClientOnly><Editor/><template #other/></ClientOnly>', /#default or #fallback/],
  ['', '<ClientOnly><Editor/><template #fallback>{{ missing }}</template></ClientOnly>', /Unknown template binding/],
  ['', '<ClientOnly><i/></ClientOnly>', /Unused client component/],
]) {
  test(`reject client boundary violation ${extra} ${html}`, () => {
    assert.throws(() => generate(widgets + extra, html), failure)
  })
}

test('native input requires an explicit .go suffix for each kind of source', () => {
  for (const filename of ['List.vue', 'List.go.ts', 'List.go.vue.bak']) {
    assert.throws(() => compile({ packageName: 'main', components: {
      List: { filename, source: '<template><p/></template>' },
    } }), /Native compilation requires a \*\.go\.vue file/)
  }
  for (const file of ['view.ts', 'view.go.vue', 'view.go.js']) {
    assert.throws(() => generate('', '<div/>', { [file]: '' }),
      /Native compilation requires a \*\.go\.ts file/)
  }
  assert.throws(() => generate("import type { Book } from './reading'"), /must use a \*\.go\.ts/)
  assert.throws(() => generate("import Row from './Row.vue'"), /must use a \*\.go\.ts/)
})

test('native generation rejects side-only registration and indirect imports with source locations', () => {
  assert.throws(() => generate('', '<div/>', { 'hidden.server.ts': 'export function x(){return 1}' }),
    /hidden.server.ts:1:1: Cannot compile a server-only module/)
  assert.throws(() => generate('', '<div/>', { 'view.go.ts': "\nexport * from './hidden.client'" }),
    /view\.go\.ts:2:1: shared code cannot import client-only/)
  assert.throws(() => generate('defineProps<{label?:string}>()', '\n  <i>{{ label.length }}</i>'),
    /List\.go\.vue:4:\d+: Unknown field string\|undefined.length/)
  assert.throws(() => generate("import ClientOnly from '@vue-go/runtime/ClientOnly.vue'; const widget='example'",
    '<ClientOnly :name="widget"/>'), /ClientOnly takes slots only/)
})

for (const [source, error] of [
  ["import type { Token } from './secret.server'", /cannot import server-only/],
  ["import Widget from './Widget.client.vue'", /cannot import client-only/],
  ["import { readFile } from 'node:fs'", /cannot import server-only/],
  ["import { unknown } from '@vue-go/runtime/format'", /Unknown paired formatting helper/],
  ['defineProps<{ name: string | number | null }>()', /one base type/],
  ['defineProps<{ names: string[] | null }>()', /Only objects can be nullable/],
  ['defineProps<{ names?: string | null }>()', /Only objects can be nullable/],
  ['interface A { id: string }; defineProps<{ a?: A | null }>()', /optional object or a nullable object/],
  ['const a: string = null', /Expected string, got null/],
  ['const a: number | null = undefined', /Only objects can be nullable/],
  ['const b = Math.random()', /Unsupported expression/],
  ['const label = (n: number) => n.toLocaleString()', /Unsupported expression/],
  ['let count = 1', /Unsupported setup statement/],
  ['const n = Date.now()', /Unsupported expression/],
  ['const mine = defineProps({ title: String })', /type-only defineProps/],
  ['defineOptions({ inheritAttrs: 1 })', /Only defineOptions/],
  ["defineOptions({ name: 'Other' })", /Only defineOptions/],
  ['defineProps<{ value: any }>()', /Unsupported TypeScript type/],
  ['import { computed } from "vue"; const a = computed(async () => 1)', /synchronous/],
  ['import { ref } from "vue"; const x = ref(true); x.value = false', /Only const/],
  ['import { ref } from "vue"; const x = ref(true); const y = !x', /Read x.value/],
  ['import { ref } from "vue"; const x = ref<boolean>("no")', /Expected bool/],
  ['import { get } from "./unregistered"; const x = get()', /Unsupported import/],
  ['import { watch } from "vue"', /Unsupported Vue API/],
  ['function show(x: string) { return x }; const n = show(true)', /Expected string/],
]) {
  test(`reject setup: ${source}`, () => {
    assert.throws(() => generate(source), err => {
      assert.match(err.message, /^List\.go\.vue:2:\d+:/)
      assert.match(err.message, error)
      return true
    })
  })
}
