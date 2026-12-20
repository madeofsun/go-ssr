import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from './index.mjs'

function generate(script, template = '<div/>', modules = {}) {
  const source = `<script setup lang="ts">\n${script}\n</script><template>${template}</template>`
  return compile({ packageName: 'main', modules, components: { List: { filename: 'List.vue', source } } })
}

function render(t, go, calls) {
  const dir = mkdtempSync(join(tmpdir(), 'vue-setup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'main.go')
  const generated = join(dir, 'list.go')
  writeFileSync(generated, go)
  writeFileSync(file, `package main
    import "fmt"
    import "vue-go-ssr/go/ssr"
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
    import { select as visible, type Data } from './items'
    const props = defineProps<Data>()
    const active = makeRef(props.onlyActive)
    const rows = computed(() => visible(props.entries, active.value))
  `, '<ul><li v-for="row in rows">{{ row.title }}</li></ul>', {
    'items.ts': `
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

for (const [source, error] of [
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
      assert.match(err.message, /^List\.vue:2:\d+:/)
      assert.match(err.message, error)
      return true
    })
  })
}
