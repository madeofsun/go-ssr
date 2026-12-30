import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile, pluginServices } from '@go-ssr/compiler-vue'

const generate = (script, template = '<div/>', modules = {}) => {
  const source = `<script setup lang="ts">\n${script}\n</script><template>${template}</template>`
  return compile({ packageName: 'main', modules, components: { List: { filename: 'List.go.vue', source } } })
}

const render = (t, go, calls, extraImports = '') => {
  const dir = mkdtempSync(join(tmpdir(), 'vue-setup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'main.go')
  const generated = join(dir, 'list.go')
  writeFileSync(generated, go)
  writeFileSync(
    file,
    `package main
    import "fmt"
    import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
    ${extraImports}
    func main() {
      var out ssr.Buffer
      ${calls}
      fmt.Print(out.String())
    }`,
  )
  return execFileSync('go', ['run', file, generated], { encoding: 'utf8' })
}

test('Go evaluates the SSR build flag in component setup and shared functions', t => {
  const go = generate(
    `import { target } from './target.go'
     const label = import.meta.env.SSR ? target() : 'browser'`,
    '<p>{{ label }}</p>',
    { 'target.go.ts': `export function target(): string { return import.meta.env.SSR ? 'server' : 'client' }` },
  )

  assert.equal(render(t, go, 'renderList(&out)'), '<p>server</p>')
})

test('nested component imports use local names and load each source once', t => {
  const sources = {
    'src/list/Card.go.vue': `<script setup lang="ts">
      import Title from '../shared/Title.go.vue'
    </script><template><section><Title text="list"/></section></template>`,
    'src/detail/Card.go.vue': `<script setup lang="ts">
      import Heading from '../shared/Title.go.vue'
    </script><template><article><Heading text="detail"/></article></template>`,
    'src/shared/Title.go.vue': `<script setup lang="ts">
      defineProps<{ text: string }>()
    </script><template><h1>{{ text }}</h1></template>`,
  }
  const source = `<script setup lang="ts">
    import ListCard from './list/Card.go.vue'
    import DetailCard from './detail/Card.go.vue'
    const props = defineProps<{ detailed: boolean }>()
    const Selected = props.detailed ? DetailCard : ListCard
  </script><template><main><list-card/><component :is="Selected"/></main></template>`
  const reads = []
  const go = compile({
    packageName: 'main',
    components: { App: { filename: 'src/App.go.vue', source } },
    readComponent(filename) {
      reads.push(filename)
      return sources[filename]
    },
  })

  assert.deepEqual(reads.sort(), Object.keys(sources).sort())
  assert.equal(
    render(t, go, 'renderApp(&out, &AppProps{Detailed: true})'),
    '<main><section><h1>list</h1></section><article><h1>detail</h1></article></main>',
  )
})

test('discovery skips browser-only imports and reuses explicitly supplied components', () => {
  const source = `<script setup lang="ts">
    import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
    import Editor from './Editor.go.vue'
    import Widget from './Widget.vue'
    import Placeholder from './Loading.go.vue'
  </script><template><ClientOnly>
    <Editor/><Widget/><template #fallback><Placeholder/></template>
  </ClientOnly></template>`
  const go = compile({
    packageName: 'main',
    components: {
      App: { filename: 'src/App.go.vue', source },
      Loading: { filename: 'src/Loading.go.vue', source: '<template><p>Loading</p></template>' },
    },
    readComponent: filename => assert.fail(`Unexpected component read: ${filename}`),
  })

  assert.match(go, /renderLoadingWith\(out, LoadingBindings\{\}/)
  assert.doesNotMatch(go, /Editor|Widget/)
})

test('discovered components stay local to files that import them', () => {
  const source = `<script setup lang="ts">import Card from './Card.go.vue'</script><template><Card/></template>`
  assert.throws(
    () =>
      compile({
        packageName: 'main',
        components: {
          App: { filename: 'src/App.go.vue', source },
          Other: { filename: 'src/Other.go.vue', source: '<template><Card/></template>' },
        },
        readComponent: () => '<template><p>Card</p></template>',
      }),
    /Unknown component Card/,
  )
})

test('discovery reports invalid imports at the importing component and terminates on cycles', () => {
  const parent = `<script setup lang="ts">import Child from './Child.go.vue'</script><template><Child/></template>`
  const compileChild = (path, read) =>
    compile({
      packageName: 'main',
      components: { App: { filename: 'src/App.go.vue', source: parent } },
      readComponent(filename) {
        if (filename === 'src/Child.go.vue') {
          return `<script setup lang="ts">import Other from '${path}'</script><template><Other/></template>`
        }
        return read(filename)
      },
    })

  assert.throws(() => compileChild('../Escape.go.vue', assert.fail), /src\/Child.go.vue:.*under src\//)
  assert.throws(() => compileChild('./App.go.vue', assert.fail), /Recursive component App/)
  assert.throws(
    () =>
      compileChild('./Missing.go.vue', filename => {
        throw new Error('Missing ' + filename)
      }),
    /src\/Child.go.vue:.*Missing src\/Missing.go.vue/,
  )
})

test('setup values are per render, refs unwrap in templates and computed values can depend on each other', t => {
  const go = generate(
    `
    import { ref, computed } from 'vue'
    type Props = { readonly heading: string; readonly amount: number }
    const input = defineProps<Props>()
    const multiplier = ref<number>(2)
    const total = computed(() => input.amount * multiplier.value)
    const format = (amount: number) => \`Total: \${amount}\`
    const label = computed(() => format(total.value))
    function title(prefix: string): string { return prefix + input.heading }
  `,
    '<p>{{ title("List ") }} / {{ label }} / {{ multiplier }}</p>',
  )

  assert.equal(
    render(
      t,
      go,
      `
    renderList(&out, &ListProps{Heading: "<one>", Amount: 1.25})
    renderList(&out, &ListProps{Heading: "two", Amount: 0})
  `,
    ),
    '<p>List &lt;one&gt; / Total: 2.5 / 2</p><p>List two / Total: 0 / 2</p>',
  )
})

test('typed ref arrays initialize checkbox groups and multi-selects', t => {
  const go = generate(
    `
    import { ref } from 'vue'
    const empty = ref<string[]>([])
    const selected = ref([1, 3])
  `,
    `<div><input type="checkbox" v-model="empty" value="other"><select multiple v-model="selected"><option value="1"/><option value="2"/></select></div>`,
  )

  assert.equal(
    render(t, go, 'renderList(&out)'),
    '<div><input type="checkbox" value="other"><select multiple><option value="1" selected></option><option value="2"></option></select></div>',
  )
})

test('imported helper filters only when enabled and leaves the input unchanged', t => {
  const go = generate(
    `
    import { ref as makeRef, computed } from 'vue'
    import { select as visible, type Data } from './items.go'
    const props = defineProps<Data>()
    const active = makeRef(props.onlyActive)
    const rows = computed(() => visible(props.entries, active.value))
  `,
    '<ul><li v-for="row in rows">{{ row.title }}</li></ul>',
    {
      'items.go.ts': `
      export type Entry = { readonly title: string; readonly active: boolean }
      export type Data = { readonly entries: readonly Entry[]; readonly onlyActive: boolean }
      export const select = (items: readonly Entry[], enabled: boolean): readonly Entry[] => {
        if (!enabled) return items
        return items.filter(item => item.active)
      }`,
    },
  )

  assert.equal(
    render(
      t,
      go,
      `
    items := []Entry{{"a", false}, {"b", true}}
    renderList(&out, &Data{items, true})
    renderList(&out, &Data{items, false})
  `,
    ),
    '<ul><!--[--><li>b</li><!--]--></ul><ul><!--[--><li>a</li><li>b</li><!--]--></ul>',
  )
})

test('shared early returns and inferred const guards narrow only the tested value', t => {
  const go = generate(
    `
    import { score, type Book } from './books.go'
    import { computed } from 'vue'
    const props = defineProps<{ readonly book: Book }>()
    const present = props.book.rating !== undefined
    const missing = !present
    const next = missing ? -1 : props.book.rating + 1
    const author = computed(() => {
      const name = props.book.author
      if (name === undefined) return "unknown"
      return name + "!"
    })
  `,
    '<p>{{ score(book) }} / {{ next }} / {{ author }}</p>',
    {
      'books.go.ts': `
      export type Book = { readonly rating?: number; readonly author?: string }
      export function score(book: Book): number {
        const hasRating = book.rating !== undefined
        if (!hasRating) return -1
        return book.rating * 2
      }`,
    },
  )

  assert.doesNotMatch(go, /ssr\.Coalesce/)
  assert.equal(
    render(
      t,
      go,
      `
    renderList(&out, &ListProps{Book: &Book{}})
    renderList(&out, &ListProps{Book: &Book{Rating: ssr.Some(0.0), Author: ssr.Some("")}})
  `,
    ),
    '<p>-1 / -1 / unknown</p><p>0 / 1 / !</p>',
  )
})

test('a stable local can guard a call result, including nested fields and false values', t => {
  const go = generate(
    `
    type Item = { readonly label?: string; readonly active?: boolean }
    const props = defineProps<{ current: Item | null }>()
    function currentItem(): Item | null { return props.current }
    function show(): string {
      const item = currentItem()
      if (!item || item.label === undefined || item.active === undefined) return "missing"
      return item.active ? item.label : item.label + " (off)"
    }
  `,
    '<p>{{ show() }}</p>',
  )

  assert.equal(
    render(
      t,
      go,
      `
    renderList(&out, &ListProps{})
    renderList(&out, &ListProps{Current: &ListItem{}})
    renderList(&out, &ListProps{Current: &ListItem{Label: ssr.Some("x"), Active: ssr.Some(false)}})
  `,
    ),
    '<p>missing</p><p>missing</p><p>x (off)</p>',
  )
})

test('narrowing follows loop bindings and filter parameters, including nested optional fields', t => {
  const go = generate(
    `
    type Item = { name?: string }
    const props = defineProps<{ items: Item[] }>()
    const named = props.items.filter(item => item.name !== undefined && item.name.length > 0)
  `,
    '<div><template v-for="item in named"><b v-if="item.name !== undefined">{{ item.name.length }}</b></template></div>',
  )

  assert.equal(
    render(
      t,
      go,
      `
    renderList(&out, &ListProps{Items: []ListItem{{}, {Name: ssr.Some("")}, {Name: ssr.Some("🌍")}}})
  `,
    ),
    '<div><!--[--><!--[--><b>2</b><!--]--><!--]--></div>',
  )
})

const guardSetup = `
  type Item = { name: string; label?: string }
  const props = defineProps<{ item?: Item; items: Item[]; score?: number; enabled: boolean }>()
  function getItem(): Item | undefined { return props.item }
`

for (const [template, failure] of [
  ['<p v-show="item !== undefined">{{ item.name }}</p>', /Unknown field/],
  ['<p v-if="!item">{{ item.name }}</p>', /Unknown field/],
  ['<p v-if="item"/><p>{{ item.name }}</p>', /Unknown field/],
  ['<p v-if="item || enabled">{{ item.name }}</p>', /Unknown field/],
  ['<p v-if="!item && enabled"/><p v-else>{{ item.name }}</p>', /Unknown field/],
  ['<p v-if="getItem()">{{ getItem().name }}</p>', /Unknown field/],
  ['<p>{{ item!.name }}</p>', /non-null assertion/],
  ['<p v-if="score">{{ score }}</p>', /Expected bool/],
  ['<p>{{ item && item.name.length > 0 }}</p>', /Expected bool/],
  [
    '<p v-if="item && item.label !== undefined"><b v-for="item in items">{{ item.label.length }}</b></p>',
    /Unknown field/,
  ],
]) {
  test(`reject unsafe guard: ${template}`, () => {
    assert.throws(() => generate(guardSetup, template), failure)
  })
}

test('reject assertions, mutation and conditions on a different binding', () => {
  assert.throws(() => generate(guardSetup + 'const name = props.item!.name'), /non-null assertion/)
  assert.throws(
    () => generate(guardSetup + 'function change(item: Item) { item.label = ""; return item.name }'),
    /Shared data is read-only/,
  )
  assert.throws(
    () =>
      generate(
        guardSetup +
          `
    const item = props.item
    const hasItem = item !== undefined
    function name(item: Item | undefined) { return hasItem ? item.name : "" }
  `,
      ),
    /Unknown field/,
  )
})

test('computed getters skip unused branches and cache per render across setup and template reads', t => {
  const go = generate(
    `
    import { computed } from 'vue'
    const props = defineProps<{ enabled: boolean; count: number }>()
    function calculate() { return props.count }
    const amount = computed(() => calculate())
    const double = computed(() => amount.value + amount.value)
  `,
    '<p v-if="enabled">{{ amount }} / {{ double }} / {{ amount }}</p>',
  )
  // Instrument the generated helper because shared TS has no side effects.
  const measured = go.replace('vCalculate := func() float64 {', 'vCalculate := func() float64 { calls++;')
  assert.notEqual(measured, go)
  assert.equal(
    render(
      t,
      measured + '\nvar calls int\n',
      `
    renderList(&out, &ListProps{})
    if calls != 0 { panic("hidden computation ran") }
    renderList(&out, &ListProps{Enabled:true, Count:0})
    renderList(&out, &ListProps{Enabled:true, Count:2})
    if calls != 2 { panic("expected one calculation per visible render") }
  `,
    ),
    '<!----><p>0 / 0 / 0</p><p>2 / 4 / 2</p>',
  )
})

test('immediate watchers initialize typed empty refs in setup order', t => {
  const go = generate(
    `
    import { computed, watch as observe, ref } from 'vue'
    const props = defineProps<{ label: string }>()
    const name = ref<string>()
    observe(() => props.label, value => { name.value = value + "!" }, { immediate: true })
    const label = computed(() => name.value ?? "fallback")
    const size = ref<number | undefined>(undefined)
    observe(label, v => size.value = v.length, { immediate: true })
    const copy = ref<number>()
    observe(size, v => { copy.value = v }, { immediate: true })
  `,
    '<p>{{ name }} {{ label }} {{ copy }}</p>',
  )

  assert.equal(
    render(
      t,
      go,
      `
    renderList(&out, &ListProps{Label:"Hi"})
    renderList(&out, &ListProps{Label:""})
  `,
    ),
    '<p>Hi! Hi! 3</p><p>! ! 1</p>',
  )
})

test('object and list spread construct independent values, including component props and shared helpers', t => {
  const go = generate(
    `
    import { insert, type Book } from './books.go'
    const props = defineProps<{ book: Book; list: Book[] }>()
    const copy = { ...props.book, title: "New" }
    const more = { ...copy, count: props.list.length }
    const rows = insert(props.list, copy)
  `,
    '<p>{{ book.title }} {{ more.title }} {{ more.count }}</p><i v-for="row in rows">{{ row.title }}</i>',
    {
      'books.go.ts': `
      export type Book = { title: string; author?: string }
      export function insert(books: Book[], book: Book): Book[] {
        return [...books, book, { ...book, title: "Last" }]
      }`,
    },
  )

  assert.equal(
    render(
      t,
      go,
      `
    input := []Book{{Title:"Old"},{Title:"untouched"},{Title:"untouched"}}
    renderList(&out, &ListProps{Book:&input[0], List:input[:1]})
    copied := sharedInsert(input[:1], &input[0])
    copied[0].Title = "changed"
    if input[0].Title != "Old" || input[1].Title != "untouched" { panic("aliased backing storage") }
  `,
    ),
    '<!--[--><p>Old New 1</p><!--[--><i>Old</i><i>New</i><i>Last</i><!--]--><!--]-->',
  )
})

test('record type aliases emit the same Go as existing interface inputs', () => {
  const props = 'defineProps<Props>()'
  const fields = '{ readonly title: string; count?: number }'
  assert.equal(generate(`type Props = ${fields}\n${props}`), generate(`interface Props ${fields}\n${props}`))
})

test('native record aliases require a non-generic object literal', () => {
  assert.throws(() => generate('type Row<T> = { value: T }'), /generics are unsupported/)
  assert.throws(
    () => generate('', '<div/>', { 'model.go.ts': 'export type Row = string' }),
    /model\.go\.ts:1:8: Use an object type literal/,
  )
})

test('reject index signatures even when v-bind could expand some named fields', () => {
  assert.throws(
    () =>
      generate(
        `type Options = {
    title: string
    [key: string]: unknown
  }
  defineProps<{ options: Options }>()`,
        '<p v-bind="options"/>',
      ),
    /List\.go\.vue:4:5: Dynamic index signatures are unsupported/,
  )
})

test('reject index signatures in shared modules and inline props at the signature location', () => {
  assert.throws(
    () =>
      generate('', '<div/>', {
        'options.go.ts': 'export type Options = {\n  [key: string]: unknown\n}',
      }),
    /options\.go\.ts:2:3: Dynamic index signatures are unsupported/,
  )
  assert.throws(
    () => generate('defineProps<{\n  [index: number]: string\n}>()'),
    /List\.go\.vue:3:3: Dynamic index signatures are unsupported/,
  )
})

for (const [source, failure] of [
  ['type A = { x?: number }; const p = defineProps<A>(); const v = { x: 1, ...p }', /Optional spread field x/],
  ['const p = defineProps<{ rows?: string[] }>(); const v = [...p.rows]', /present array/],
  ['const p = defineProps<{ title: string }>(); const v = [...p.title]', /present array/],
  ['const v = [...[1], "x"]', /Expected float64/],
  ['const v = { ["title"]: 1 }', /static record fields/],
  ['const v = [1,,2]', /Sparse arrays/],
  ['const v = { ...[1] }', /present record/],
]) {
  test('reject unsafe spread: ' + source, () => assert.throws(() => generate(source), failure))
}

for (const [body, failure] of [
  ['watch(source, v => target.value = v)', /immediate/],
  ['watch(source, async v => target.value = v, { immediate:true })', /synchronous/],
  ['watch(source, v => { target.value = v; target.value = 2 }, { immediate:true })', /assign one ref/],
  ['watch(source, v => target.value = target.value ?? v, { immediate:true })', /own target/],
  ['const stale = target.value; watch(source, v => target.value = v, { immediate:true })', /unread/],
  ['watch(source, v => source.value = v, { immediate:true })', /unread/],
]) {
  test('reject unsafe watcher: ' + body, () =>
    assert.throws(
      () =>
        generate(`
    import { watch, ref } from 'vue'
    const source = ref(1)
    const target = ref<number>()
    ${body}`),
      failure,
    ),
  )
}

test('a local parameter shadows the global undefined value', t => {
  const go = generate(
    `
    function label(undefined: string | undefined) { return undefined ?? "fallback" }
  `,
    '<p>{{ label("known") }} {{ label(undefined) }}</p>',
  )

  assert.equal(render(t, go, 'renderList(&out)'), '<p>known fallback</p>')
})

test('typed nullish initializers and paired formatters work in setup and shared functions', t => {
  const go = generate(
    `
    import { ref } from 'vue'
    import { formatUTC as utc } from '@go-ssr/runtime/format'
    import { price } from './prices.go'
    const discount = ref<number | undefined>(undefined)
    const expired: boolean | undefined = undefined
    const when = utc(0)
  `,
    '<p>{{ when }} {{ price(discount) }} {{ expired === undefined }} {{ price(1.25) }}</p>',
    {
      'prices.go.ts': `
      import { formatFixed } from '@go-ssr/runtime/format'
      export function price(n: number | undefined): string {
        return formatFixed(n ?? 0, 1)
      }`,
    },
  )

  assert.equal(render(t, go, 'renderList(&out)'), '<p>1970-01-01T00:00:00.000Z 0.0 true 1.3</p>')
})

test('scalar records are plain Go structs with fresh decoding at the boundary', t => {
  const go = generate(
    'defineProps<{label:string; count?:number; enabled?:boolean}>()',
    '<p>{{ label }} {{ count ?? 3 }} {{ enabled ?? false }}</p>',
  )

  assert.doesNotMatch(go, /Unmarshal|MarshalJSON|"encoding\/json"|"fmt"|"bytes"/)
  assert.equal(
    render(
      t,
      go,
      `
    var props ListProps
    for _, input := range []string{\`{"label":"first","count":0,"enabled":true}\`, \`{}\`} {
      if err := ssr.UnmarshalFresh([]byte(input), &props); err != nil { panic(err) }
      renderList(&out, &props)
    }
  `,
    ),
    '<p>first 0 true</p><p> 3 false</p>',
  )
})

test('pointers preserve missing, empty and nullable fields across JSON round trips', t => {
  const go = generate(`
    type Category = { name: string }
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
  const html = render(
    t,
    go,
    `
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
  `,
    'import "encoding/json"',
  )

  assert.deepEqual(
    html
      .trim()
      .split('\n')
      .map(line => JSON.parse(line)),
    [
      { category: { name: 'x' }, selected: null, books: [], labels: [], enabled: false, rating: 0 },
      { selected: { name: 'y' }, books: [{ name: 'b' }], labels: ['null'] },
      { selected: null },
      { selected: null },
      { selected: null, books: [] },
    ],
  )
})

const widgets = `
  import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
  import Editor from './TextEditor.go.vue'
`

test('ClientOnly compiles just the local fallback, with or without a default slot template', t => {
  const go = generate(
    widgets + 'defineProps<{label:string}>()',
    `
    <div><ClientOnly>
      <Editor :value="label.toUpperCase()" @input="save($event)" />
      <template #fallback><b>{{ label }}</b></template>
    </ClientOnly><ClientOnly><template #default><Editor /></template></ClientOnly></div>`,
  )

  assert.doesNotMatch(go, /Editor|save|toUpperCase/)
  assert.equal(
    render(t, go, 'renderList(&out, &ListProps{Label:"a&b"})'),
    '<div><!--[--><b>a&amp;b</b><!--]--><!--[--><!--]--></div>',
  )
})

test('one .go.vue import can render in the fallback and the browser default slot', t => {
  const go = compile({
    packageName: 'main',
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">${widgets}</script>
        <template><ClientOnly>
          <Editor label="browser"/>
          <template #fallback><Editor label="server"/></template>
        </ClientOnly></template>`,
      },
      Editor: {
        filename: 'TextEditor.go.vue',
        source: `<script setup lang="ts">
        defineProps<{ label: string }>()
        const edit = $clientOnly(() => { window.print() })
      </script><template><button @click="edit">{{ label }}</button></template>`,
      },
    },
  })

  assert.doesNotMatch(go, /browser|window\.print/)
  assert.equal(render(t, go, 'renderList(&out)'), '<!--[--><button>server</button><!--]-->')
})

for (const [html, failure] of [
  ['<Editor/>', /Expected a registered component import/],
  [
    '<ClientOnly><Editor/><template #fallback><Editor/></template></ClientOnly>',
    /Expected a registered component import/,
  ],
  ['<ClientOnly><Editor/><template #other/></ClientOnly>', /#default, #fallback or #error/],
  ['<ClientOnly><Editor/><template #fallback>{{ missing }}</template></ClientOnly>', /Unknown template binding/],
  ['<ClientOnly><i/></ClientOnly>', /Expected a registered component import/],
]) {
  test(`reject invalid ClientOnly usage ${html}`, () => {
    assert.throws(() => generate(widgets, html), failure)
  })
}

test('native input requires an explicit .go suffix for each kind of source', () => {
  for (const filename of ['List.vue', 'List.go.ts', 'List.go.vue.bak']) {
    assert.throws(
      () =>
        compile({
          packageName: 'main',
          components: {
            List: { filename, source: '<template><p/></template>' },
          },
        }),
      /Native compilation requires a \*\.go\.vue file/,
    )
  }

  for (const file of ['view.ts', 'view.go.vue', 'view.go.js']) {
    assert.throws(() => generate('', '<div/>', { [file]: '' }), /Native compilation requires a \*\.go\.ts file/)
  }

  assert.throws(() => generate("import type { Book } from './reading'"), /must use a \*\.go\.ts/)
  assert.throws(() => generate("import Row from './Row.vue'"), /ClientOnly default slot/)
})

test('shared records need no wrappers and cannot be mutated through aliases', () => {
  const props = `type User = { name: string; scores: number[] }
    const props = defineProps<{ user: User }>()
    const alias = props.user`
  assert.match(generate(props, '<p>{{ alias.name }}</p>'), /type ListUser struct/)
  assert.throws(() => generate(props + '\nalias.name = "changed"'), /Shared data is read-only/)
  assert.throws(() => generate(props + '\nconst size = alias.scores.push(1)'), /push\(\) can mutate/)
})

test('native modules and shared setup reject classes but browser handlers can use them', () => {
  assert.throws(
    () => generate('', '<div/>', { 'user.go.ts': 'export class User {}' }),
    /user\.go\.ts:1:8: Classes are forbidden.*record type/,
  )
  assert.throws(() => generate('const model = class {}'), /List\.go\.vue:2:15: Classes are forbidden/)
  assert.doesNotMatch(generate('', '<button @click="() => { class User {} }"/>'), /class User/)
  assert.throws(() => generate('const created = new Date(0)'), /List\.go\.vue:2:17: Constructor calls are unsupported/)
})

test('native generation rejects side-only registration and indirect imports with source locations', () => {
  assert.throws(
    () => generate('', '<div/>', { 'hidden.server.ts': 'export function x(){return 1}' }),
    /hidden.server.ts:1:1: Cannot compile a server-only module/,
  )
  assert.throws(
    () => generate('', '<div/>', { 'view.go.ts': "\nexport * from './hidden.client'" }),
    /view\.go\.ts:2:1: shared code cannot import client-only/,
  )
  assert.throws(
    () => generate('defineProps<{label?:string}>()', '\n  <i>{{ label.length }}</i>'),
    /List\.go\.vue:4:\d+: Unknown field string\|undefined.length/,
  )
  assert.throws(
    () =>
      generate(
        "import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'; const widget='example'",
        '<ClientOnly :name="widget"/>',
      ),
    /ClientOnly takes slots and an optional when="visible"/,
  )
})

for (const [source, error] of [
  ["import type { Token } from './secret.server'", /cannot import server-only/],
  ["import Widget from './Widget.client.vue'", /ClientOnly default slot/],
  ["import { readFile } from 'node:fs'", /cannot import server-only/],
  ["import { unknown } from '@go-ssr/runtime/format'", /Unknown paired formatting helper/],
  ['defineProps<{ name: string | number | null }>()', /one base type/],
  ['defineProps<{ names: string[] | null }>()', /Only objects can be nullable/],
  ['defineProps<{ names?: string | null }>()', /Only objects can be nullable/],
  ['type A = { id: string }; defineProps<{ a?: A | null }>()', /optional object or a nullable object/],
  ['const a: string = null', /Expected string, got null/],
  ['const a: number | null = undefined', /Only objects can be nullable/],
  ['const b = Math.random()', /Unsupported expression/],
  ['const label = (n: number) => n.toLocaleString()', /Unsupported expression/],
  ['const count = 1; count = 2', /read-only/],
  ['const n = Date.now()', /Unsupported expression/],
  ['const mine = defineProps({ title: String })', /type-only defineProps/],
  ['defineOptions({ inheritAttrs: 1 })', /Only defineOptions/],
  ["defineOptions({ name: 'Other' })", /Only defineOptions/],
  ['defineProps<{ value: any }>()', /Unsupported TypeScript type/],
  ['import { computed } from "vue"; const a = computed(async () => 1)', /synchronous/],
  ['import { ref } from "vue"; const x = ref(true); x.value = false', /Shared data is read-only/],
  ['import { ref } from "vue"; const x = ref(true); const y = !x', /Read x.value/],
  ['import { ref } from "vue"; const x = ref<boolean>("no")', /Expected bool/],
  ['import { get } from "./unregistered"; const x = get()', /Unsupported import/],
  ['import { watch } from "vue"; watch(() => 1, () => {})', /immediate: true/],
  ['function show(x: string) { return x }; const n = show(true)', /Expected string/],
]) {
  test(`reject setup: ${source}`, () => {
    assert.throws(
      () => generate(source),
      err => {
        assert.match(err.message, /^List\.go\.vue:2:\d+:/)
        assert.match(err.message, error)
        return true
      },
    )
  })
}

test('computed component selectors compile both prop contracts without a runtime registry', t => {
  const component = label => ({
    filename: label + '.go.vue',
    source: `<script setup lang="ts">defineProps<{ text: string }>()</script><template><b>${label} {{ text }}</b></template>`,
  })
  const build = binding =>
    compile({
      packageName: 'main',
      components: {
        Pick: {
          filename: 'Pick.go.vue',
          source: `<script setup lang="ts">
      import { computed } from 'vue'
      import First from './First.go.vue'
      import Second from './Second.go.vue'
      const props = defineProps<{ enabled: boolean }>()
      const view = computed(() => props.enabled ? First : Second)
    </script><template><component :is="view" ${binding}/></template>`,
        },
        First: component('First'),
        Second: component('Second'),
      },
    })

  assert.throws(() => build(''), /Missing props for First/)
  assert.equal(
    render(
      t,
      build('text="selected"'),
      `
    renderPick(&out, &PickProps{Enabled:true})
    renderPick(&out, &PickProps{})
  `,
    ),
    '<b>First selected</b><b>Second selected</b>',
  )
})

test('explicit setup failures preserve only a public status and stop rendering', t => {
  const script = `import { createError as denied } from '@go-ssr/runtime/errors'
    if (true) throw denied({ status: 403, message: 'Access denied' })`
  const go = generate(script, '<p>private</p>')
  const result = render(
    t,
    go,
    `
  renderList(&out)
  fmt.Printf("%v|", out.Err())
  `,
  )
  assert.equal(result, 'Access denied|')
  assert.throws(() => generate(script.replace('403', '200')), /public fields only/)
  assert.throws(() => generate(script.replace('403,', '403, secret: "hidden",')), /public fields only/)
})

test('independent generated async siblings start together and publish ordered output', t => {
  const go = compile({
    packageName: 'main',
    modules: {
      'load.go.ts': `import { defineQuery } from '@go-ssr/runtime/data'
        export type Input = { id: string }
        export type Item = { label: string }
        export const request = defineQuery<Input, Item>('/api/item')
        export async function load(input: Input): Promise<Item> { return await request(input) }`,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        exported: true,
        source: `<script setup lang="ts">import Item from './Item.go.vue'</script>
          <template><Suspense><main><Item id="first"><i>projected</i></Item><hr/><Item id="second"/></main></Suspense></template>`,
      },
      Item: {
        filename: 'Item.go.vue',
        source: `<script setup lang="ts">
            import { load } from './load.go'
            const props = defineProps<{ id: string }>()
            const item = await load({ id: props.id })
          </script>
          <template><p>{{ item.label }}<slot/></p><Teleport to="#status"><b>{{ item.label }}</b></Teleport></template>`,
      },
    },
  })

  const html = render(
    t,
    go,
    `started := make(chan string, 2)
    release := make(chan struct{})
    server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
      id := r.URL.Query().Get("id")
      started <- id
      select {
      case <-release:
        w.Header().Set("Content-Type", "application/json")
        fmt.Fprintf(w, "{%q:%q}", "label", id)
      case <-r.Context().Done():
      }
    }))
    defer server.Close()
    defer close(release)
    client, err := data.NewClient(server.URL, 5*time.Second)
    if err != nil { panic(err) }
    out.SetRequest(context.Background(), client)
    done := make(chan struct{})
    go func() { RenderList(&out); close(done) }()
    ids := map[string]bool{}
    for range 2 {
      select {
      case id := <-started: ids[id] = true
      case <-time.After(4*time.Second): panic("async sibling did not start while the first was pending")
      }
    }
    if !ids["first"] || !ids["second"] { panic(ids) }
    release <- struct{}{}
    release <- struct{}{}
    <-done
    if err := out.Err(); err != nil { panic(err) }
    fmt.Print(out.Teleports()["#status"])`,
    `import ("context"; "net/http"; "net/http/httptest"; "time"; "github.com/madeofsun/go-ssr/packages/runtime/go/data")`,
  )
  const source = '<!--teleport start--><!--teleport end-->'
  const target = '<!--teleport start anchor-->'
  const anchor = '<!--teleport anchor-->'
  assert.equal(
    html,
    `${target}<b>first</b>${anchor}${target}<b>second</b>${anchor}` +
      `<main><!--[--><p>first<!--[--><i>projected</i><!--]--></p>${source}<!--]--><hr>` +
      `<!--[--><p>second<!--[--><!--]--></p>${source}<!--]--></main>`,
  )
})

test('ErrorBoundary replaces a failed subtree and its failed nested fallback', t => {
  const go = compile({
    packageName: 'main',
    modules: {
      'fail.go.ts': `export async function fail(): Promise<string> {
        throw Error('private upstream details')
      }`,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        exported: true,
        source: `<script setup lang="ts">
            import ErrorBoundary from '@go-ssr/runtime/ErrorBoundary.go.vue'
            import Bad from './Bad.go.vue'
          </script>
          <template><main>
            <ErrorBoundary>
              <ErrorBoundary>
                <p>discarded default</p>
                <Teleport to="#status"><i>discarded target</i></Teleport>
                <Bad/>
                <template #error><p>discarded fallback</p><Bad/></template>
              </ErrorBoundary>
              <template #error="{ error, clearBoundaryError }">
                <button @click="clearBoundaryError">{{ error.status }} {{ error.message }}</button>
              </template>
            </ErrorBoundary>
            <b>preserved sibling</b>
          </main></template>`,
      },
      Bad: {
        filename: 'Bad.go.vue',
        source: `<script setup lang="ts">
            import { fail } from './fail.go'
            const label = await fail()
          </script><template><p>{{ label }}</p></template>`,
      },
    },
  })

  const html = render(
    t,
    go,
    `out.SetRequest(context.Background(), nil)
    RenderList(&out)
    if err := out.Err(); err != nil { panic(err) }
    if out.Teleports() != nil { panic(out.Teleports()) }
    setup, err := json.Marshal(out.SetupData())
    if err != nil { panic(err) }
    fmt.Println(string(setup))`,
    'import ("context"; "encoding/json")',
  )

  assert.equal(
    html,
    '{"/0@ErrorBoundary:!error":{"status":500,"message":"Internal Server Error"}}\n' +
      '<main><!--[--><button>500 Internal Server Error</button><!--]--><b>preserved sibling</b></main>',
  )
})

test('shared setup rejects plugin services missing from the shared registry', () => {
  const script = ''
  const message = /Unknown shared plugin service dialog/

  assert.throws(() => generate(script + '\nconst services = $injections', '<p>{{ services.dialog }}</p>'), message)
  assert.throws(() => generate(script + '\nconst dialog = $injections.dialog', '<p>{{ dialog }}</p>'), message)
  assert.throws(() => generate(script + '\nconst { dialog } = $injections', '<p>{{ dialog }}</p>'), message)
})

test('setup and shared parameters support nested patterns, defaults, computed keys and rest', t => {
  const go = generate(
    `
 import {describe} from './describe.go'
 type Address={city:string,street?:string}
 type Person={name:string, address:Address}
 const person: Person={name:'N',address:{city:'I'}}
 const key='address'
 const { [key]:{city:town,street='main'}, ...rest }=person
 const [first='a',,third='c',...tail]=['A','B']
 const label=describe(['value'])`,
    '<p>{{ rest.name }} {{ town }} {{ street }} {{ first }} {{ third }} {{ tail.length }} {{ label }}</p>',
    { 'describe.go.ts': "export function describe([name='missing']: string[]){return name}" },
  )
  assert.equal(render(t, go, 'renderList(&out)'), '<p>N I main A c 0 value</p>')
})

test('injections and shared composables resolve against each render buffer', t => {
  const services = new Map<string, any>([
    ['user', { fields: new Map([['name', 'string']]) }],
    ['price', { params: ['float64'], result: 'string' }],
  ])
  const go = compile({
    packageName: 'main',
    services,
    modules: { 'label.go.ts': 'export function label(): string {return $injections.user.name}' },
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
 import {label} from './label.go'
 const {user:{name}}=$injections
 const text=label()
 </script><template><p>{{name}} {{text}} {{ $injections.price(10) }}</p></template>`,
      },
    },
  })
  const calls = `for _,name:=range []string{"A","B"}{
 out.SetRequest(ssr.WithServices(context.Background(),ssr.Services{"user":map[string]any{"name":name},"price":func(n float64)string{return name}}),nil)
 renderList(&out)
 }`
  assert.equal(render(t, go, calls, 'import "context"'), '<p>A A A</p><p>B B B</p>')
})

test('inferred injection signatures pass arrays and optional values through native setup and helpers', t => {
  const services = pluginServices(`
    export default { setup() {
      const prices = (names: string[]) => names.map(name => name.length)
      const label = (name: string) => name ? name : undefined
      return { provide: { prices, label } }
    }}
  `)
  const go = compile({
    packageName: 'main',
    services,
    modules: {
      'label.go.ts': `export function title(name: string): string {
        return $injections.label(name) ?? 'none'
      }`,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
          import { title } from './label.go'
          const { prices } = $injections
          const amounts = prices(['one', 'four'])
        </script>
        <template><p>{{ amounts.length }} {{ title('') }} {{ title('Book') }}</p></template>`,
      },
    },
  })
  const calls = `out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
    "prices": func(names []string) []float64 {
      return []float64{float64(len(names[0])), float64(len(names[1]))}
    },
    "label": func(name string) *string {
      if name == "" { return nil }
      return &name
    },
  }), nil)
  renderList(&out)
  if err := out.Err(); err != nil { panic(err) }`

  assert.equal(render(t, go, calls, 'import "context"'), '<p>2 none Book</p>')
})

test('a destructuring assignment can initialize fresh locals without permitting alias writes', t => {
  const go = generate(
    `
 let first:string,last:string
 ;[first='a',,last='c']=['A','B']
 `,
    '<p>{{first}} {{last}}</p>',
  )
  assert.equal(render(t, go, 'renderList(&out)'), '<p>A c</p>')
  assert.throws(() => generate("const item={name:'N'}; [item.name]=['new']"), /read-only/)
})

test('dynamic record keys can miss and nullable values skip destructuring defaults', t => {
  const go = generate(
    `
    type Names={short:string,long:string}
    type Result={name:string}
    const props=defineProps<{keyName:string,current:Result|null}>()
    const names:Names={short:'A',long:'Alice'}
    const {[props.keyName]:label='missing'}=names
    const {current={name:'default'}}=props
    const text=current===null?'null':current.name
 `,
    '<p>{{label}} {{text}}</p>',
  )

  assert.equal(
    render(
      t,
      go,
      `
 renderList(&out,&ListProps{KeyName:"long"})
 renderList(&out,&ListProps{KeyName:"absent",Current:&ListResult{Name:"present"}})
 `,
    ),
    '<p>Alice null</p><p>missing present</p>',
  )
})

test('object rest forwards exactly the remaining props to a child and a typed helper', t => {
  const go = compile({
    packageName: 'main',
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
          import Button from './Button.go.vue'
          type Attrs = {
            title: string
            id: string
          }
          function describe(value: Attrs) { return value.id + value.title }
          const { label, ...attrs } = defineProps<{
            label: string
            id: string
            title: string
          }>()
        </script>
        <template><div>{{ label }} {{ describe(attrs) }}<Button v-bind="attrs" /></div></template>`,
      },
      Button: {
        filename: 'Button.go.vue',
        source: `<script setup lang="ts">
          const props = defineProps<{
            id: string
            title: string
          }>()
        </script><template><button v-bind="props">Go</button></template>`,
      },
    },
  })

  const html = render(t, go, 'renderList(&out,&ListProps{Label:"Hi", ID:"x", Title:"y"})')
  assert.equal(html, '<div>Hi xy<button id="x" title="y">Go</button></div>')
  assert.throws(() => generate("const { id, ...attrs } = { id: 'x' }", '<p>{{ attrs.id }}</p>'), /Unknown field/)
})

test('local swaps capture both inputs and defaults see earlier assignments', t => {
  const script = `
    type Pair = {
      first: string
      second?: string
    }
    function join(input: Pair) {
      let left = 'old', right = 'before'
      ;({ first: left, second: right = left } = input)
      return left + right
    }
    let first = 'A', second = 'B'
    const read = () => first
    const before = read()
    ;[first, second] = [second, first]
    let n = 1
    n = n + 2
    const pair: Pair = { first }
    const label = join(pair)
    let target = pair
    target = { first: second }
  `
  const go = generate(script, '<p>{{before}} {{read()}} {{second}} {{n}} {{label}} {{pair.first}} {{target.first}}</p>')
  assert.equal(render(t, go, 'renderList(&out)'), '<p>A B A 3 BB B A</p>')
  assert.throws(() => generate("let user = {name:'A'}; ({ name: user.name } = user)"), /read-only/)
})

test('destructured defaults and computed keys keep the values from the declaration', t => {
  const script = `
    type Names = {
      first: string
      last: string
    }
    function choose(values: string[]) {
      let fallback = 'initial'
      const [value = fallback] = values
      fallback = 'later'
      return value + '/' + fallback
    }
    let key = 'first'
    const names: Names = { first: 'Ada', last: 'Lovelace' }
    const { [key]: name = 'unknown' } = names
    let fallback = 'before'
    const values: string[] = []
    const [value = fallback] = values
    key = 'last'
    fallback = 'after'
  `
  const go = generate(script, '<p>{{ name }} {{ value }} {{ choose(values) }}</p>')
  assert.equal(render(t, go, 'renderList(&out)'), '<p>Ada before initial/later</p>')
})

test('injections and direct helpers accept the same record and preserve nullable results', t => {
  const services = pluginServices(`
    type Book = {
      id: string
      title: string
      pages?: number
    }
    const select = (book: Book | null): Book | null => book
    export default {setup() { return {provide:{select}} }}
  `)
  const go = compile({
    packageName: 'main',
    services,
    modules: {
      'book.go.ts': `
        export type Book = {
          id: string
          title: string
          pages?: number
        }
        export function direct(book: Book | null): Book | null { return book }
        export function injected(book: Book | null): Book | null { return $injections.select(book) }
      `,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
      import {direct,injected,type Book} from './book.go'
      const book: Book = {id:'1', title:'News',pages:3}
      const selected: Book | null = $injections.select(book)
      const missing = $injections.select(null)
      const original = direct(book)
    </script><template><p>{{ selected?.title }} {{ original?.title }} {{ injected(book)?.id }} {{ missing?.title ?? 'none' }} {{ $injections.select({id:'2',title:'More'})?.title }}</p></template>`,
      },
    },
  })

  const calls = `
    type Book struct {ID string; Title string; Pages *float64}
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "select": func(book *Book) *Book { return book },
    }), nil)
    renderList(&out)
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(render(t, go, calls, 'import "context"'), '<p>News News 1 none More</p>')
})

test('record arrays pass between paired services, shared helpers, setup and templates', t => {
  const book = `type Book = {
    id: string
    title: string
    pages?: number
  }`
  const services = pluginServices(`
    ${book}
    const select = (books: readonly Book[]): Book[] => books.filter(book => book.pages !== undefined)
    const count = (books?: Book[]) => books?.length ?? -1
    const featured: Book[] = [{ id: 'd', title: 'Four', pages: 4 }]
    export default { setup() { return { provide: { select, count, featured } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    modules: {
      'books.go.ts': `
        export ${book}
        export function direct(books: Book[]): Book[] { return books.filter(book => book.pages !== undefined) }
        export function injected(books: Book[]): Book[] { return $injections.select(books) }
      `,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
          import { direct, injected, type Book } from './books.go'
          const books: Book[] = [
            { id: 'a', title: 'One', pages: 0 },
            { id: 'b', title: 'Two' },
            { id: 'c', title: 'Three', pages: 3 },
          ]
          const selected: Book[] = $injections.select(books)
          const inferred = $injections.select($injections.featured)
          const missing: Book[] | undefined = undefined
        </script>
        <template><div>{{ direct(books).length }} {{ injected(books).length }} {{ direct(inferred).length }} {{ $injections.count(selected) }} {{ $injections.count([]) }} {{ $injections.count(missing) }} {{ $injections.count() }}<i v-for="book in selected" :key="book.id">{{ book.title }} {{ book.pages }}</i></div></template>`,
      },
    },
  })

  const calls = `
    type Book struct { ID string; Title string; Pages *float64 }
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "featured": []Book{{ID:"d", Title:"Four", Pages:ssr.Some(4.0)}},
      "select": func(books []Book) []Book {
        return ssr.Filter(books, func(book *Book) bool { return book.Pages != nil })
      },
      "count": func(books *[]Book) float64 {
        if books == nil { return -1 }
        return float64(len(*books))
      },
    }), nil)
    renderList(&out)
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(
    render(t, go, calls, 'import "context"'),
    '<div>2 2 1 2 0 -1 -1<!--[--><i>One 0</i><i>Three 3</i><!--]--></div>',
  )
})

test('record arrays inside a record retain field names and values across provider calls', t => {
  const types = `
    type Book = { title: string }
    type Shelf = { books: Book[] }
  `
  const services = pluginServices(`
    ${types}
    const catalog = (shelf: Shelf): Shelf => shelf
    export default { setup() { return { provide: { catalog } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
          ${types}
          const shelf: Shelf = { books: [{title:'One'}] }
          const selected: Shelf = $injections.catalog(shelf)
        </script>
        <template><div><i v-for="book in selected.books">{{ book.title }}</i></div></template>`,
      },
    },
  })

  const calls = `
    type Book struct { Title string }
    type Shelf struct { Books []Book }
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "catalog": func(shelf *Shelf) *Shelf { return shelf },
    }), nil)
    renderList(&out)
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(render(t, go, calls, 'import "context"'), '<div><!--[--><i>One</i><!--]--></div>')
})

test('recursive records cross shared helpers, plugin arrays and named component types', t => {
  const category = `interface Category {
    label: string
    children: Category[]
  }`
  const services = pluginServices(`
    ${category}
    const roots: Category[] = [{ label: 'Books', children: [{ label: 'Fiction', children: [] }] }]
    const select = (items: Category[]): Category[] => items
    export default { setup() { return { provide: { roots, select } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    modules: {
      'tree.go.ts': `
        export ${category}
        export function direct(items: Category[]): Category[] { return items }
        export function injected(items: Category[]): Category[] { return $injections.select(items) }
      `,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
          import { direct, injected, type Category } from './tree.go'
          const roots: Category[] = direct($injections.roots)
          const items = injected(roots)
        </script>
        <template><div><i v-for="item in items">{{ item.label }}<b v-for="child in item.children">{{ child.label }} {{ child.children.length }}</b></i></div></template>`,
      },
    },
  })

  const calls = `
    type Category struct { Label string; Children []Category }
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "roots": []Category{{Label:"Books", Children:[]Category{{Label:"Fiction"}}}},
      "select": func(items []Category) []Category { return items },
    }), nil)
    renderList(&out)
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(
    render(t, go, calls, 'import "context"'),
    '<div><!--[--><i>Books<!--[--><b>Fiction 0</b><!--]--></i><!--]--></div>',
  )
})

test('conditionals can choose the same recursive type from separate injections and calls', t => {
  const services = pluginServices(`
    interface Category {
      label: string
      children: Category[]
    }
    const roots: Category[] = []
    const featured: Category[] = []
    const select = (items: Category[]): Category[] => items
    export default { setup() { return { provide: { roots, featured, select } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
          const props = defineProps<{ all: boolean }>()
          const items = props.all ? $injections.roots : $injections.featured
          const selected = props.all ? $injections.select(items) : items
        </script>
        <template><p v-for="item in selected">{{ item.label }} {{ item.children.length }}</p></template>`,
      },
    },
  })

  const calls = `
    type Category struct { Label string; Children []Category }
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "roots": []Category{{Label:"Books", Children:[]Category{{Label:"Dune"}}}},
      "featured": []Category{{Label:"Dune"}},
      "select": func(items []Category) []Category { return items },
    }), nil)
    renderList(&out, &ListProps{All:true})
    renderList(&out, &ListProps{})
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(render(t, go, calls, 'import "context"'), '<!--[--><p>Books 1</p><!--]--><!--[--><p>Dune 0</p><!--]-->')
})

test('nullable and optional recursive fields work in setup and preserve their JSON representation', t => {
  const types = `
    type Link = {
      text: string
      next: Link | null
      related?: Group
    }
    interface Group { first: Link }
  `
  const services = pluginServices(`
    ${types}
    const echo = (link: Link): Link => link
    export default { setup() { return { provide: { echo } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
          ${types}
          const first: Link = { text: 'one', next: { text: 'two', next: null }, related: { first: { text: 'three', next: null } } }
          const result: Link = $injections.echo(first)
        </script>
        <template><p>{{ result.text }} {{ result.next?.text }} {{ result.related ? result.related.first.text : '' }}</p></template>`,
      },
    },
  })

  const calls = `
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "echo": func(link *ListLink) *ListLink {
        data, err := json.Marshal(link)
        if err != nil || string(data) != \`{"text":"one","next":{"text":"two","next":null},"related":{"first":{"text":"three","next":null}}}\` { panic(string(data)) }
        var copy ListLink
        if err := json.Unmarshal(data, &copy); err != nil { panic(err) }
        return &copy
      },
    }), nil)
    renderList(&out)
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(render(t, go, calls, 'import "context"; import "encoding/json"'), '<p>one two three</p>')
})

test('a directly injected recursive record retains omitted optional children', t => {
  const services = pluginServices(`
    type Entry = {
      text: string
      next?: Entry
    }
    const root: Entry = { text: 'Start' }
    const read = (item: Entry) => item.next?.text ?? item.text
    export default { setup() { return { provide: { root, read } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    components: {
      List: {
        filename: 'List.go.vue',
        source:
          '<template><p>{{ $injections.read($injections.root) }} {{ $injections.root.next?.text }}</p></template>',
      },
    },
  })

  const calls = `
    type Entry struct { Text string; Next *Entry }
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "root": &Entry{Text:"Start", Next:&Entry{Text:"End"}},
      "read": func(entry *Entry) string { return entry.Next.Text },
    }), nil)
    renderList(&out, ListBindings{})
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(render(t, go, calls, 'import "context"'), '<p>End End</p>')
})

test('paired providers can enter the same mutually recursive records from opposite ends', t => {
  const services = pluginServices(`
    type Folder = {
      name: string
      first?: Entry
    }
    type Entry = {
      label: string
      folder?: Folder
    }
    const root = (): Folder => ({ name: 'Books', first: { label: 'Dune' } })
    const label = (entry: Entry | null, folder: Folder) => folder.first?.label ?? folder.name
    export default { setup() { return { provide: { root, label } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    components: {
      List: {
        filename: 'List.go.vue',
        source: '<template><p>{{ $injections.label(null, $injections.root()) }}</p></template>',
      },
    },
  })

  const calls = `
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "root": func() *Folder { return &Folder{Name:"Books", First:&Entry{Label:"Dune"}} },
      "label": func(entry *Entry, folder *Folder) string { return folder.First.Label },
    }), nil)
    renderList(&out, ListBindings{})
    if err := out.Err(); err != nil { panic(err) }`
  const declarations = `import "context"
    type Folder struct { Name string; First *Entry }
    type Entry struct { Label string; Folder *Folder }`
  assert.equal(render(t, go, calls, declarations), '<p>Dune</p>')
})

test('overlapping recursive paths share identical contracts from each entry point', () => {
  const services = pluginServices(`
    type Folder = {
      book?: Book
      shelf?: Shelf
    }
    type Shelf = { book?: Book }
    type Book = { folder?: Folder }
    const folders: Folder[] = []
    const shelves: Shelf[] = []
    export default { setup() { return { provide: { folders, shelves } } } }
  `)

  const folders = services.get('folders')
  const shelves = services.get('shelves')
  assert.equal(folders.records.size, 3)
  assert.deepEqual(folders.records, shelves.records)
})

test('incompatible recursive fields fail compilation even when the child array is empty', () => {
  const services = pluginServices(`
    type Entry = {
      children: Entry[]
      text: string
    }
    const read = (item: Entry) => item.text
    export default { setup() { return { provide: { read } } } }
  `)

  assert.throws(
    () =>
      compile({
        packageName: 'main',
        services,
        components: {
          List: {
            filename: 'List.go.vue',
            source: `<script setup lang="ts">
          type Entry = {
            children: Entry[]
            text: number
          }
          const root: Entry = { children: [], text: 10 }
          const text = $injections.read(root)
        </script><template><p>{{ text }}</p></template>`,
          },
        },
      }),
    /Expected string, got float64/,
  )
})

test('injections reject incompatible record arrays and unsupported element types at the call', () => {
  const services = pluginServices(`
    type Book = { title: string }
    type Nested = Nested[]
    const count = (books: Book[]) => books.length
    const nullable = (books: (Book | null)[]) => books.length
    const recursive = (items: Nested) => items.length
    export default { setup() { return { provide: { count, nullable, recursive } } } }
  `)
  const check = (call: string) =>
    compile({
      packageName: 'main',
      services,
      components: {
        List: {
          filename: 'List.go.vue',
          source: `<script setup lang="ts">
          type Product = { price: number }
          const products: Product[] = []
          const total = $injections.${call}
        </script><template><p>{{ total }}</p></template>`,
        },
      },
    })

  assert.throws(() => check('count(products)'), /Missing record field title/)
  assert.throws(() => check('nullable([])'), /Cannot use \$injections.nullable: Expected a scalar or record array/)
  assert.throws(() => check('recursive([])'), /Cannot use \$injections.recursive: Recursive/)
})

test('async injections return record arrays to annotated setup and shared loaders', t => {
  const services = pluginServices(`
    type Book = { title: string }
    const load = async (books: Book[]): Promise<Book[]> => books
    export default { setup() { return { provide: { load } } } }
  `)
  const go = compile({
    packageName: 'main',
    services,
    modules: {
      'books.go.ts': `
        export type Book = { title: string }
        export async function again(books: Book[]): Promise<Book[]> {
          return await $injections.load(books)
        }
      `,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">import Item from './Item.go.vue'</script><template><Suspense><Item/></Suspense></template>`,
      },
      Item: {
        filename: 'Item.go.vue',
        source: `<script setup lang="ts">
          import { again, type Book } from './books.go'
          const first: Book[] = await $injections.load([{title:'A'}])
          const second = await again(first)
        </script><template><p><i v-for="book in second">{{ book.title }}</i></p></template>`,
      },
    },
  })

  const calls = `
    type Book struct { Title string }
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "load":func(ctx context.Context, books []Book) ([]Book,error) {
        return append(books, Book{Title:"B"}),ctx.Err()
      },
    }), nil)
    renderList(&out)
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(render(t, go, calls, 'import "context"'), '<p><!--[--><i>A</i><i>B</i><i>B</i><!--]--></p>')
})

test('omission and explicit undefined preserve defaults and optional arguments for direct and injected calls', t => {
  const helpers = `
    function label(value: string, suffix = value) { return value + suffix }
    function select(value?: string) { return value ?? 'none' }
  `
  const services = pluginServices(helpers + 'export default { setup() { return {provide:{label,select}} } }')
  const go = compile({
    packageName: 'main',
    services,
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<script setup lang="ts">
      ${helpers}
      const first = label('A')
      const second = $injections.label('A')
      const empty = $injections.select('')
    </script><template><p>{{first}} {{second}} {{ label('B', undefined) }} {{ $injections.label('B', undefined) }} {{ select() }} {{ $injections.select() }} {{empty}}!</p></template>`,
      },
    },
  })
  const calls = `
    out.SetRequest(ssr.WithServices(context.Background(), ssr.Services{
      "label": func(value string, suffix *string) string {
        if suffix == nil { return value + value }
        return value + *suffix
      },
      "select": func(value *string) string {
        if value == nil {return "none"}
        return *value
      },
    }), nil)
    renderList(&out)
    if err := out.Err(); err != nil { panic(err) }`
  assert.equal(render(t, go, calls, 'import "context"'), '<p>AA AA BB BB none none !</p>')
})

test('async injections use the active request in setup and in a loader after awaiting', t => {
  const services = pluginServices(`
    export default { setup() {
      const load = async (label = 'fallback'): Promise<string> => label
      const format = (label: string) => label
      return { provide: { load, format, suffix: '!' } }
    }}
  `)
  const go = compile({
    packageName: 'main',
    services,
    modules: {
      'load.go.ts': `
      function marked(label: string): string {
        return $injections.format(label)
      }
      export async function twice(): Promise<string> {
        const first = await $injections.load()
        const second = await $injections.load(marked(first))
        return second + $injections.suffix
      }
    `,
    },
    components: {
      List: {
        filename: 'List.go.vue',
        exported: true,
        source: `<script setup lang="ts">import Item from './Item.go.vue'</script><template><Suspense><Item/></Suspense></template>`,
      },
      Item: {
        filename: 'Item.go.vue',
        source: `<script setup lang="ts">
        import {twice} from './load.go'
        const text = await $injections.load('book')
        const second = await twice()
      </script><template><p>{{ text }} {{ second }}</p></template>`,
      },
    },
  })
  const calls = `
    type ctxKey struct{}
    for _, name := range []string{"A","B"} {
      ctx:=context.WithValue(context.Background(), ctxKey{}, name)
      out.SetRequest(ssr.WithServices(ctx,ssr.Services{
        "format":func(label string) string { return "[" + label + "]" },
        "suffix":name,
        "load":func(ctx context.Context, label *string) (string,error) {
          if ctx.Value(ctxKey{})!=name {panic("lost request")}
          if label == nil {return name,nil}
          return name+*label,ctx.Err()
        },
      }),nil)
      RenderList(&out)
      if err:=out.Err();err!=nil {panic(err)}
    }

    ctx:=ssr.WithServices(context.Background(), ssr.Services{
      "load":func(context.Context,*string) (string,error) { return "ok",nil },
      "suffix":"ok",
    })
    if _,err:=Twice(ctx,nil);err==nil {panic("missing helper provider error")}`
  assert.equal(render(t, go, calls, 'import "context"'), '<p>Abook A[A]A</p><p>Bbook B[B]B</p>')
})
