import assert from 'node:assert/strict'
import test from 'node:test'
import { compile, CompilerDiagnostic, vueGoBoundaries } from '@go-ssr/compiler-vue'

const checkBoth = (filename, source, check) => {
  const native = filename.endsWith('.vue')
    ? { components: { Page: { filename, source } } }
    : { modules: { [filename]: source } }
  const vite = vueGoBoundaries()
  vite.configResolved({ root: '/app', build: {} })

  for (const action of [
    () => compile({ packageName: 'demo', ...native }),
    () => vite.transform(source, '/app/' + filename),
  ]) {
    assert.throws(action, error => {
      assert.ok(error instanceof CompilerDiagnostic)
      assert.equal(error.filename, filename)
      assert.ok(error.hint)
      check(error)
      return true
    })
  }
}

for (const [write, message = /Shared data is read-only/, expected = write] of [
  ['alias.title = "new"'],
  ['alias.title += "!"'],
  ['alias.scores[0]++'],
  ['--alias.scores.length'],
  ['delete alias.title'],
  ['({ title: alias.title } = input.row)', /Shared data is read-only/, '{ title: alias.title } = input.row'],
  ['shallow.row.title = "x"'],
  ['copied[0].title = "x"'],
  ['alias.scores["push"](1)'],
  ['alias.scores?.splice(0)'],
  ['alias.scores.sort()'],
  ['alias.scores.fill(1)'],
  ['Object.assign(alias, input.row)'],
  ['Reflect.set(alias, "title", "x")'],
  ['input.rows.filter(row => row.title = "x")', /Shared data is read-only/, 'row.title = "x"'],
  ['alias.scores[method](1)', /indirect method/],
  ['Array.prototype.push.call(alias.scores, 1)', /indirect method/],
  ['queueMicrotask(() => 1)', /detached callbacks/],
  ['Task.sleep(1).then(() => 1)', /Raw Promise helpers/],
  ['let count', /immutable/],
]) {
  test('check nested task effects before lowering ' + write, () => {
    const source = `import { Routine as Task } from '@go-ssr/runtime/async'
type Row = { title?: string, scores: number[] }
type Input = { row: Row, rows: Row[] }
export async function inspect(input: Input, method: string) {
  const alias = input.row
  const shallow = { ...input }
  const copied = [...input.rows]
  return await Task.parallel({
    nested: async () => await Task.withTimeout(50, async () => {
      ${write}
      return 1
    }),
    sibling: async () => alias.scores.length,
  })
}`
    checkBoth('input.go.ts', source, error => {
      assert.match(error.reason, message)
      assert.equal(error.start.line, 10)
      const span = error.sourceLine.slice(error.start.column - 1, error.end.column - 1)
      assert.equal(span, expected)
    })
  })
}

test('check both setup and shared template expressions', () => {
  const script = '<script setup lang="ts">const data = defineProps<{ rows: number[] }>()'
  for (const source of [
    script + '\ndata.rows.reverse()</script><template><p/></template>',
    script + '</script><template><p>{{ data.rows.pop() }}</p></template>',
    script + '</script><template><p :title="data.rows.sort()"/></template>',
  ]) {
    checkBoth('Page.go.vue', source, error => assert.match(error.reason, /Shared data is read-only/))
  }
})

test('only the direct immediate watcher write is exempt inside a watcher', () => {
  const page = body => `<script setup lang="ts">
import { watch as observe, ref as box } from 'vue'
const count = box(1)
const target = box<number>()
${body}
</script><template><button @click="count++">{{ count }}</button></template>`
  const init = 'observe(count, v => target.value = v, { immediate: true })'
  const vite = vueGoBoundaries()
  vite.configResolved({ root: '/app', build: {} })

  assert.doesNotThrow(() => vite.transform(page(init), '/app/Page.go.vue'))
  assert.throws(() => vite.transform(page(init + '\n' + init), '/app/Page.go.vue'), /exactly once/)
  checkBoth('Page.go.vue', page(init.replace('= v,', '= count.value++, ')), error => {
    assert.match(error.reason, /read-only/)
  })
})

test('className and CSS v-bind are forbidden in both builds', () => {
  for (const [source, message] of [
    ['<template><p className="x"/></template>', /className/],
    ['<template><p :className="x"/></template>', /className/],
    ['<template><p/></template><style scoped>p {color: v-bind(accent)}</style>', /CSS v-bind/],
  ]) {
    checkBoth('Page.go.vue', source, error => assert.match(error.reason, message))
  }
})

test('shared components use ErrorBoundary for recovery in both targets', () => {
  const source = `<script setup lang="ts">
import { ref as box, onErrorCaptured as capture } from 'vue'
const failed = box(false)
capture(() => { failed.value = true; return false })
</script><template><strong v-if="failed">Unavailable</strong><slot v-else/></template>`

  checkBoth('Page.go.vue', source, error => assert.match(error.reason, /ErrorBoundary/))
})

test('parallel callbacks cannot write a captured local even inside a deadline', () => {
  const source = `import { Routine } from '@go-ssr/runtime/async'
    export async function conflict() {
      let value = 'before'
      return await Routine.parallel({
        write: async () => await Routine.withTimeout(100, async () => {
          value = 'after'
          return value
        }),
        read: async () => value,
      })
    }`
  checkBoth('conflict.go.ts', source, error => assert.match(error.reason, /captured binding value/))
})
