import assert from 'node:assert/strict'
import test from 'node:test'
import { checkSource } from './boundaries.mjs'
import { compile } from './index.mjs'

const page = (script, template) =>
  `<script setup lang="ts">\n${script}\n</script><template>${template}</template>`
const project = source => checkSource('Page.go.vue', source)
const generate = source => compile({
  packageName: 'demo', components: { Page: { filename: 'Page.go.vue', source } },
})

test('trailing $ allows browser state, typed emits, JS libraries and lifecycle callbacks', () => {
  const source = page(`import { ref, onMounted as mount, computed } from 'vue'
import { notify } from 'toast-library'
const count = ref(0)
const doubled = computed(() => count.value * 2)
const emit$ = defineEmits<{ change: [count: number] }>()
const history$ = new Map<number, Date>()
let sequence$ = 0
function increment$() {
  class Entry { time = new Date() }
  history$.set(sequence$++, new Entry().time)
  count.value++
  notify(window.location.href)
  emit$('change', count.value)
}
mount(() => { document.title = String(history$.size) })`,
  '<button @click="increment$">{{ doubled }}</button>')
  const { source: server, clientImports } = project(source)
  assert.equal(server.length, source.length)
  assert.equal(server.indexOf('{{ doubled }}'), source.indexOf('{{ doubled }}'))
  assert.match(server, /import { ref,\s+computed }/)
  assert.match(server, /defineEmits<\{ change:/)
  assert.deepEqual([...clientImports], ['toast-library'])
  for (const code of [server, generate(source)]) {
    assert.doesNotMatch(code, /toast-library|notify|history\$|sequence\$|emit\$|increment\$|window|mount|Entry/)
  }
})

const events = 'defineEmits<{ save: [] }>()'
const emitter = 'const emit$ = ' + events
const emitHint = /const emit\$ = defineEmits/

test('typed emit$ is available to inline handlers and keeps the Vue SSR event contract', () => {
  const source = page(emitter, `<button @click.stop="emit$('save')">Save</button>`)
  assert.match(project(source).source, /defineEmits<\{ save: \[\] \}>\(\)/)
  assert.doesNotMatch(project(source).source, /emit\$/)
  assert.doesNotMatch(generate(source), /defineEmits|emit\$/)
  assert.throws(() => generate(page(emitter, '<p>{{ emit$ }}</p>')), /Browser-only binding emit\$/)
})

for (const script of [
  events, 'const emit = ' + events, 'const send$ = ' + events, 'let emit$ = ' + events,
  'const { emit$ } = ' + events, emitter + ', count = 0', 'const emit$ = wrap(' + events + ')',
  'function setup$() { const emit$ = ' + events + ' }',
]) {
  test('require the exact emit$ declaration for ' + script, () => {
    const source = page(script, '<button/>')
    for (const check of [project, generate, s => checkSource('Widget.vue', s)]) {
      assert.throws(() => check(source), emitHint)
    }
  })
}

for (const expression of [
  '$emit', "$emit('save')", "() => $emit('save')", "save(); $emit('save')",
  "this.$emit('save')", "this['$emit']('save')", "child?.$emit('save')", "child[`$emit`]('save')",
]) {
  test('forbid $emit in browser handlers before projection ' + expression, () => {
    const source = page(emitter, `<button @click="${expression}"/>`)
    for (const check of [project, generate, s => checkSource('Widget.vue', s)]) {
      assert.throws(() => check(source), error => {
        assert.match(error.message, /\.vue:3:\d+: \$emit is forbidden/)
        assert.match(error.hint, emitHint)
        return true
      })
    }
  })
}

test('the event rule covers setup, template-only components and ClientOnly content', () => {
  const forbidden = /\$emit is forbidden/
  assert.throws(() => generate(page("function save$() { $emit('save') }", '<button @click="save$"/>')), forbidden)
  assert.throws(() => generate('<template><button @click="$emit"/></template>'), forbidden)
  assert.throws(() => generate(page("import ClientOnly from '@vue-go/runtime/ClientOnly.go.vue'",
    '<ClientOnly><button @click="$emit"/></ClientOnly>')), forbidden)
  assert.throws(() => generate(page('', `<button @click="emit$('save')"/>`)), emitHint)
  assert.throws(() => checkSource('Widget.vue', '<script>export default { save() { this.$emit() } }</script>'), forbidden)
})

test('event rules ignore literal text, strings and comments', () => {
  const source = page(`// $emit()
const label = '$emit'`, `<button @click="log('$emit')">{{ label }} $emit</button>`)
  assert.match(generate(source), /\$emit/)
  checkSource('Widget.vue', page("const emit$ = defineEmits(['save'])", `<button @click="emit$('save')"/>`))
})

test('event-only functions can use plain Vue syntax and reference a shared helper', () => {
  const source = page(`import { ref } from 'vue'
const count = ref(0)
function twice(n: number) { return n * 2 }
function edit() { count.value = twice(count.value) }
const click = () => setTimeout(edit, 1)`,
  '<button @click.stop="click()">{{ twice(count) }}</button>')
  assert.match(project(source).source, /function twice/)
  assert.doesNotMatch(generate(source), /setTimeout|edit/)
})

test('the compiler reports the complete path from a computed value to a browser function', () => {
  const source = page(`import { computed } from 'vue'
function increment$() { return 1 }
function helper() { return increment$() }
const total = computed(() => helper())`, '<button @click="increment$">{{ total }}</button>')
  assert.throws(() => generate(source), /Page.go.vue:4:\d+: Browser-only binding increment\$.*template → total → helper → increment\$/)
})

test('unmarked functions used by both handlers and the renderer must still be pure', () => {
  const source = page(`import { ref, computed } from 'vue'
const count = ref(0)
function edit() { return ++count.value }
const total = computed(() => edit())`, '<button @click="edit">{{ total }}</button>')
  assert.throws(() => generate(source), /Shared data is read-only[\s\S]+SSR path template → total → edit/)
})

for (const template of [
  '<p>{{ value$ }}</p>', '<div :key="value$"/>', '<div v-if="value$"/>',
  '<div v-bind="value$"/>', '<button @[value$]="click"/>', '<slot :name="value$"/>',
  '<div v-for="item in value$">{{ item }}</div>',
  '<div v-if="value$" v-for="value$ in others">{{ value$ }}</div>',
]) {
  test('render dependency ' + template + ' cannot use a browser binding', () => {
    assert.throws(() => project(page('const value$ = window.name', template)), /template → value\$/)
  })
}

test('loop and callback parameters shadow browser names', () => {
  const source = page(`const item$ = window.name
const items = ['hello']
const names = items.filter(item$ => item$.length > 0)`,
  '<div v-for="item$ in names">{{ item$ }}</div>')
  assert.doesNotMatch(project(source).source, /window/)
})

test('browser data can feed ClientOnly content and cannot feed the fallback', () => {
  const script = `import ClientOnly from '@vue-go/runtime/ClientOnly.go.vue'
const title$ = window.name`
  const wrapper = text => page(script,
    `<ClientOnly><div>{{ title$ }}</div><template #fallback><p>${text}</p></template></ClientOnly>`)
  assert.doesNotMatch(generate(wrapper('waiting')), /window|title\$/)
  assert.throws(() => generate(wrapper('{{ title$ }}')), /template → title\$/)
})

test('a renamed browser export still cannot be used by SSR', () => {
  const source = page("import { send$ as send } from './helpers.go'", '<p>{{ send() }}</p>')
  assert.throws(() => generate(source), /Browser-only binding send/)
})

test('an unmarked initializer runs in SSR even when only a handler reads it', () => {
  const source = page('const data$ = window.name\nconst initial = data$', '<button @click="log(initial)"/>')
  assert.throws(() => generate(source), /setup → initial → data\$/)
})

for (const [script, reason] of [
  ["import { readFile as read$ } from 'node:fs'", /client code cannot import server-only/],
  ["async function load$() { await import('./data.server') }", /client code cannot import server-only/],
  ['const props$ = defineProps<{ title: string }>()', /component contracts/],
  ['const emit$ = defineEmits(["change"])', /type-only declaration/],
  ['const data$ = await read()', /suspend shared setup/],
  ['const data$ = (await read()).value', /suspend shared setup/],
  ['const a$ = 1, b = 2', /separately/],
  ['const { a$ } = item', /separately/],
  ['const $data = new Map()', /Constructor calls/],
]) {
  test('browser boundaries reject ' + script, () => {
    assert.throws(() => generate(page(script, '<p/>')), reason)
  })
}

const widget = `import ClientOnly from '@vue-go/runtime/ClientOnly.go.vue'
import Editor from './Editor.vue'`

test('Go renders only the fallback and requires no registration for a plain Vue component', () => {
  const source = page(widget, `<ClientOnly><Editor/><template #fallback>Offline</template></ClientOnly>`)
  assert.doesNotMatch(project(source).source, /Editor/)
  const go = generate(source)
  assert.match(go, /Offline/)
  assert.doesNotMatch(go, /Editor/)
})

for (const [extra, template] of [
  ['', '<Editor/>'],
  ['', '<ClientOnly><Editor/><template #fallback><Editor/></template></ClientOnly>'],
  ['', '<ClientOnly><Editor/></ClientOnly><button @click="show(Editor)"/>'],
  ['', '<ClientOnly><Editor/></ClientOnly><component :is="Editor"/>'],
  ['', '<ClientOnly><component :is="Editor"/></ClientOnly>'],
  ['', '<ClientOnly><i/></ClientOnly>'],
  ['const alias$ = Editor', '<ClientOnly><Editor/></ClientOnly>'],
  ['function show$() { return Editor }', '<ClientOnly><Editor/></ClientOnly>'],
]) {
  test('plain Vue imports require a static tag in ClientOnly ' + extra + template, () => {
    assert.throws(() => generate(page(widget + '\n' + extra, template)), /ClientOnly default slot/)
  })
}

test('a same-named local wrapper cannot authorize plain Vue components', () => {
  const fake = widget.replace('@vue-go/runtime/ClientOnly.go.vue', './ClientOnly.go.vue')
  assert.throws(() => generate(page(fake, '<ClientOnly><Editor/></ClientOnly>')), /ClientOnly default slot/)
})
