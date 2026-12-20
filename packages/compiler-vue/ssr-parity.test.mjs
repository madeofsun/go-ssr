// Independent examples for Vue's server-renderer and compiler-ssr test families.
// See ROADMAP.md for upstream links and the boundaries of this comparison.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { before, test } from 'node:test'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compile } from './index.mjs'

const examples = {
  Text: {
    scalars: '<p>{{ count }} / {{ enabled }} / {{ text }}</p>',
    encoded: '<span>&lt;note&gt; &amp; `code` ${literal}</span>',
    comments: '<div>before<!-- editorial note -->after</div>',
    multiline: '<div>\n   <b>{{ text }}</b>\n   <i>tail</i>\n</div>',
    roots: '<header>{{ text }}</header><footer>{{ count }}</footer>',
  },
  Element: {
    voidTags: '<main><hr><input type="text"><br><img alt="cover"></main>',
    textarea: '<div><textarea :value="text"></textarea></div>',
    omitted: '<section ref="panel" :key="text" @click="enabled = false" title="panel" />',
    staticFlags: '<input disabled checked="checked" readonly>',
  },
  RenderAttrs: {
    escaped: '<div :title="text"><p :data-text="text">{{ text }}</p></div>',
    boolean: '<input :checked="enabled" :disabled="!enabled" :aria-checked="enabled">',
    nestedFlags: '<form><button :disabled="enabled" :aria-disabled="enabled">Run</button></form>',
    empty: '<p :title="empty"><i :title="empty"/></p>',
    nullable: '<div :title="note"><span :title="note">{{ note }}</span></div>',
    names: '<label :htmlFor="text" :data-count="count">Field</label>',
    classString: '<div :class="text"><span :class="text"/></div>',
  },
  VIf: {
    placeholder: '<p v-if="enabled">{{ text }}</p>',
    branches: '<i v-if="enabled">yes</i><b v-else-if="count > 0">some</b><em v-else>none</em>',
    multi: '<template v-if="enabled"><b>one</b><b>two</b></template><i v-else>empty</i>',
    list: '<template v-if="enabled"><p v-for="row in rows">{{ row.title }}</p></template>',
  },
  VFor: {
    text: '<template v-for="row in rows">{{ row.title }}</template>',
    multi: '<template v-for="row in rows"><b>{{ row.title }}</b><i>{{ row.active }}</i></template>',
    nested: '<div v-for="row in rows"><span v-for="item in row.items">{{ row.title }} {{ item.name }}</span></div>',
    conditional: '<ul><li v-for="row in rows"><b v-if="row.active">{{ row.title }}</b></li></ul>',
  },
}

const base = { text: '  A < "B" & C  ', empty: '', count: 0, enabled: false, rows: [] }
const states = [
  base,
  { ...base, note: null, count: 2.5 },
  { ...base, note: '', text: '', enabled: true },
  { ...base, note: 'x&y', enabled: true, rows: [
    { title: '<x>', active: false, items: [] },
    { title: 'y', active: true, items: [{ name: 'α' }, { name: 'β' }] },
  ] },
]
const schema = `
  export interface Item { name: string }
  export interface Row { title: string; active: boolean; items: readonly Item[] }
  export interface Data {
    text: string; empty: string; count: number; enabled: boolean
    note?: string | null; rows: readonly Row[]
  }
`
const templates = Object.entries(examples).flatMap(([group, cases]) =>
  Object.entries(cases).map(([example, template]) => ({
    name: group + example[0].toUpperCase() + example.slice(1), template,
  })))

let results
before(() => {
  // Compile once for the whole matrix. Decode the same JSON into generated Go types.
  const components = Object.fromEntries(templates.map(({ name, template }) => [name, {
    filename: name + '.vue',
    source: `<script setup lang="ts">import type { Data } from './data'
      defineProps<Data>()</script><template>${template}</template>`,
  }]))
  const generated = compile({ packageName: 'main', modules: { 'data.ts': schema }, components })
  const dir = mkdtempSync(join(tmpdir(), 'vue-parity-'))
  try {
    const file = join(dir, 'main.go')
    const views = join(dir, 'views.go')
    writeFileSync(views, generated)
    writeFileSync(file, `package main
      import ("encoding/json"; "os"; "vue-go-ssr/go/ssr")
      func main() {
        var states []Data
        if err := json.NewDecoder(os.Stdin).Decode(&states); err != nil { panic(err) }
        views := []func(*ssr.Buffer, *Data){${templates.map(t => 'render' + t.name).join(',')}}
        var output []string
        for _, view := range views {
          for i := range states {
            var out ssr.Buffer
            view(&out, &states[i])
            output = append(output, out.String())
          }
        }
        if err := json.NewEncoder(os.Stdout).Encode(output); err != nil { panic(err) }
      }`)
    results = JSON.parse(execFileSync('sh', ['scripts/go.sh', 'run', file, views], {
      input: JSON.stringify(states), encoding: 'utf8',
    }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

for (const [index, { name, template }] of templates.entries()) {
  test(`Vue SSR parity: ${name}`, async () => {
    for (const [i, state] of states.entries()) {
      const component = { props: [...Object.keys(base), 'note'], template, compilerOptions: { comments: false } }
      const expected = await renderToString(createSSRApp(component, state))
      assert.equal(results[index * states.length + i], expected, `${template} with input ${i}`)
    }
  })
}
