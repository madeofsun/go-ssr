import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compile } from '@go-ssr/compiler-vue'

const generate = template => {
  return compile({
    packageName: 'main',
    records: { Entry: { heading: 'string', active: 'bool' } },
    components: {
      List: {
        filename: 'List.go.vue',
        source: `<template>${template}</template>`,
        bindings: { entries: '[]Entry', title: 'string' },
      },
    },
  })
}

test('only selected component entry points are exported from the Go package', () => {
  const go = compile({
    packageName: 'vueApp',
    components: {
      App: { filename: 'App.go.vue', source: '<template><Child/></template>', exported: true },
      Child: { filename: 'Child.go.vue', source: '<template><p>Child</p></template>' },
    },
  })

  assert.match(go, /^package vueApp$/m)
  assert.match(go, /func RenderApp\(/)
  assert.match(go, /func renderChild\(/)
  assert.doesNotMatch(go, /func Render(?:Child|AppWith)/)
})

test('a different template compiles to executable Go matching Vue SSR', async t => {
  const template = `<section :title="title">
    <h2>Items &amp; totals ({{ entries.length }})</h2>
    <p v-for="entry in entries" :key="entry.heading">
      <b v-if="entry.active" :title="entry.heading">{{ entry.heading }}: {{ entry.heading.length }}</b>
      <i v-else>Hidden</i>
    </p>
  </section>`
  const state = {
    title: '',
    entries: [
      { heading: '🌍<&', active: true },
      { heading: 'other', active: false },
    ],
  }
  const expected = await renderToString(createSSRApp({ template, props: ['title', 'entries'] }, state))
  const dir = mkdtempSync(join(tmpdir(), 'vue-go-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const generated = join(dir, 'list.go')
  writeFileSync(generated, generate(template))
  const file = join(dir, 'main.go')
  writeFileSync(
    file,
    `package main
    import "fmt"
    import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"

    type Entry struct { Heading string; Active bool }
    func main() {
      var out ssr.Buffer
      renderList(&out, ListBindings{Entries: []Entry{{"🌍<&", true}, {"other", false}}})
      fmt.Print(out.String())
    }
  `,
  )
  const html = execFileSync('go', ['run', file, generated], { encoding: 'utf8' })
  assert.equal(html, expected)
})

test('reject SFC CSS expressions separately from ordinary scoped CSS', () => {
  const source = '<template><p/></template><style scoped>p { color: v-bind(title) }</style>'
  assert.throws(
    () =>
      compile({
        packageName: 'main',
        components: {
          List: { filename: 'List.go.vue', source, bindings: { title: 'string' } },
        },
      }),
    /CSS v-bind/,
  )
})

test('literal content cannot introduce unused Go imports or loop indices', () => {
  const go = generate('<div v-for="entry in entries">strconv. [i0]</div>')
  assert.match(go, /for range ctx.Entries/)
  assert.doesNotMatch(go, /"strconv"/)
})

test('a generated view can exceed the child process output buffer', () => {
  const content = 'x'.repeat(1024 * 1024)
  assert.ok(generate(`<div>${content}</div>`).includes(content))
})

for (const [source, error] of [
  ['<p>{{ missing }}</p>', /Unknown field ListBindings.missing/],
  ['<p v-if="title">Text</p>', /Expected bool, got string/],
  ['<p>{{ title.toUpperCase() }}</p>', /Unsupported expression: CallExpression/],
  ['<p>{{ entries.includes(title) }}</p>', /requires a string array/],
  ['<p>{{ [title].includes(title, 0) }}</p>', /one string argument/],
  ['<p>{{ [title].includes(1) }}</p>', /Expected string/],
  ['<p v-html="entries"/>', /v-html expects a trusted HTML string/],
  ['<p v-html.foo="title"/>', /plain v-html/],
  ['<List v-html="title"/>', /native element/],
  ['<p v-html="title">other</p>', /only source/],
  ['<textarea v-model="title" v-html="title"/>', /only source/],
  ['<p :innerHTML="title"/>', /Unsupported attribute innerHTML/],
  ['<p className="active"/>', /className is forbidden/],
  ['<div><span :className="title"/></div>', /className is forbidden/],
  ['<p v-bind="{className: title}"/>', /Use class or :class/],
  ['<div><svg :onLoad="title"/></div>', /Unsupported attribute/],
  ['<p v-text.foo="title"/>', /plain v-text/],
  ['<List v-text="title"/>', /native element/],
  ['<p v-once="title"/>', /plain v-once/],
  ['<p v-memo="[load()]"/>', /array of binding names/],
  ['<TransitionGroup :tag="title"><i/></TransitionGroup>', /static TransitionGroup tag/],
  ['<i v-for="n in 2.5">{{ n }}</i>', /integer literal/],
  ['<i v-for="n in title.length">{{ n }}</i>', /Array v-for/],
  ['<p :[title]="title" />', /static attribute name/],
  ['<p v-bind="entries" />', /present record/],
  ['<p :style="{ [title]: title }" />', /dynamic prop/],
  ['<p :class="{ a: true, a: false }" />', /duplicate class\/style key a/],
  ['<p :style="{ marginTop: 1, marginTop: 2 }" />', /duplicate class\/style key marginTop/],
  ['<p :class="{ __proto__: true }" />', /class\/style key __proto__/],
  ['<slot :name="title" :title="title"/><slot :name="title"/>', /same fields/],
  ['<slot :name="entries"/>', /Expected string/],
  ['<slot :title="title"/><slot/>', /same fields/],
  ['<slot :a="title" :A="title"/>', /Duplicate slot field/],
  ['<List :entries="entries" :title="title"/>', /Recursive component/],
  ['<component :is="title"/>', /Use imported components/],
  ['<component is="script"/>', /supported literal HTML/],
  ['<Teleport :to="entries"/>', /Expected string/],
  ['<p v-for="(row, key, index) in entries">{{ index }}</p>', /optional index/],
  ['<p v-for="({ missing }, i) in entries">{{ i }}</p>', /known v-for record field/],
  ['<p v-for="({ heading = title }, i) in entries">{{ heading }}</p>', /simple v-for alias/],
  ['<p v-for="(v,k) in { [title]: title }">{{ k }}</p>', /dynamic prop/],
  ['<input v-model="title.trim()" />', /simple v-model field/],
  ['<input v-model.bad="title" />', /Unsupported v-model modifier/],
  ['<input type="file" v-model="title" />', /file inputs/],
  ['<List v-model="title" />', /native input/],
  ['<input type="checkbox" v-model="entries" />', /Unsupported form model type/],
  ['<p v-show="title" />', /Expected bool/],
  ['<p v-show.foo="title" />', /plain v-show/],
  ['<Other />', /Unknown component Other/],
]) {
  test(`reject ${source}`, () => {
    assert.throws(
      () => generate(source),
      err => {
        assert.match(err.message, /^List.go.vue:/)
        assert.match(err.message, error)
        return true
      },
    )
  })
}

for (const [outlet, param, error] of [
  ['<slot/>', '{ msg }', /provides slot props/],
  ['<slot msg="ok"/>', '{ missing }', /Unknown slot prop missing/],
  ['<slot msg="ok"/>', '{ msg = "default" }', /without defaults/],
  ['<slot msg="ok"/>', '{ ...rest }', /without defaults/],
  ['<slot msg="ok"/>', '{ msg: { text } }', /shallow slot/],
  ['<slot msg="ok"/>', 'props', /Unknown field .*\.missing/],
]) {
  test(`reject invalid slot binding ${param} for ${outlet}`, () => {
    const source = `<template><Child v-slot='${param}'>{{ props.missing }}</Child></template>`
    assert.throws(
      () =>
        compile({
          packageName: 'main',
          components: {
            Parent: { filename: 'Parent.go.vue', source },
            Child: { filename: 'Child.go.vue', source: `<template>${outlet}</template>` },
          },
        }),
      error,
    )
  })
}

test('computed slot registration rejects incompatible outlet types', () => {
  assert.throws(
    () =>
      compile({
        packageName: 'main',
        components: {
          Parent: {
            filename: 'Parent.go.vue',
            bindings: { name: 'string' },
            source: '<template><Child><template #[name]="{msg}">{{ msg }}</template></Child></template>',
          },
          Child: {
            filename: 'Child.go.vue',
            source: '<template><slot name="a" msg="hello"/><slot name="b" :msg="123"/></template>',
          },
        },
      }),
    /single slot props shape/,
  )
})
