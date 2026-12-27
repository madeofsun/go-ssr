import assert from 'node:assert/strict'
import test from 'node:test'
import { boundaryGraph, checkSource } from '../dist/boundaries.js'
import { compile } from '@go-ssr/compiler-vue'

const page = (script, template) => `<script setup lang="ts">\n${script}\n</script><template>${template}</template>`
const project = source => checkSource('Page.go.vue', source)
const generate = source =>
  compile({
    packageName: 'demo',
    components: { Page: { filename: 'Page.go.vue', source } },
  })

test('$clientOnly allows browser state, typed emits, JS libraries and lifecycle callbacks', () => {
  const source = page(
    `import { ref, onMounted as mount, computed } from 'vue'
import { notify } from 'toast-library'
const count = ref(0)
const doubled = computed(() => count.value * 2)
const emit = defineEmits<{ change: [count: number] }>()
const history = new Map<number, Date>()
let sequence = 0
const increment = $clientOnly(() => {
  class Entry { time = new Date() }
  history.set(sequence++, new Entry().time)
  count.value++
  notify(window.location.href)
  emit('change', count.value)
})
mount(() => { document.title = String(history.size) })`,
    '<button @click="increment">{{ doubled }}</button>',
  )
  const { source: server, clientSource, clientImports } = project(source)

  assert.equal(clientSource.length, source.length)
  assert.doesNotMatch(clientSource, /\$clientOnly/)
  assert.match(clientSource, /history.set\(sequence\+\+/)
  assert.equal(server.length, source.length)
  assert.equal(server.indexOf('{{ doubled }}'), source.indexOf('{{ doubled }}'))
  assert.match(server, /import { ref,\s+computed }/)
  assert.match(server, /defineEmits<\{ change:/)
  assert.deepEqual([...clientImports], ['toast-library'])

  for (const code of [server, generate(source)]) {
    assert.doesNotMatch(code, /toast-library|notify|history|sequence|emit|increment|window|mount|Entry|\$clientOnly/)
  }
})

const events = 'defineEmits<{ save: [] }>()'
const emitter = 'const emit = ' + events
const emitHint = /const emit = defineEmits/

test('typed emit is available to inline handlers and keeps the Vue SSR event contract', () => {
  const source = page(emitter, `<button @click.stop="emit('save')">Save</button>`)
  assert.match(project(source).source, /defineEmits<\{ save: \[\] \}>\(\)/)
  assert.doesNotMatch(project(source).source, /emit/)
  assert.doesNotMatch(generate(source), /defineEmits|emit/)
  assert.throws(() => generate(page(emitter, '<p>{{ emit }}</p>')), /Browser-only binding emit/)
})

for (const script of [
  events,
  'const emit$ = ' + events,
  'const send = ' + events,
  'let emit = ' + events,
  'const { emit } = ' + events,
  emitter + ', count = 0',
  'const emit = wrap(' + events + ')',
  'const setup = $clientOnly(() => { const emit = ' + events + ' })',
]) {
  test('require the exact emit declaration for ' + script, () => {
    const source = page(script, '<button/>')
    for (const check of [project, generate, s => checkSource('Widget.vue', s)]) {
      assert.throws(() => check(source), emitHint)
    }
  })
}

for (const expression of [
  '$emit',
  "$emit('save')",
  "() => $emit('save')",
  "save(); $emit('save')",
  "this.$emit('save')",
  "this['$emit']('save')",
  "child?.$emit('save')",
  "child[`$emit`]('save')",
]) {
  test('forbid $emit in browser handlers before projection ' + expression, () => {
    const source = page(emitter, `<button @click="${expression}"/>`)
    for (const check of [project, generate, s => checkSource('Widget.vue', s)]) {
      assert.throws(
        () => check(source),
        error => {
          assert.match(error.message, /\.vue:3:\d+: \$emit is forbidden/)
          assert.match(error.hint, emitHint)
          return true
        },
      )
    }
  })
}

test('the event rule covers setup, template-only components and ClientOnly content', () => {
  const forbidden = /\$emit is forbidden/
  assert.throws(
    () => generate(page("const save = $clientOnly(() => { $emit('save') })", '<button @click="save"/>')),
    forbidden,
  )
  assert.throws(() => generate('<template><button @click="$emit"/></template>'), forbidden)
  assert.throws(
    () =>
      generate(
        page(
          "import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'",
          '<ClientOnly><button @click="$emit"/></ClientOnly>',
        ),
      ),
    forbidden,
  )
  assert.throws(() => generate(page('', `<button @click="emit('save')"/>`)), emitHint)
  assert.throws(
    () => checkSource('Widget.vue', '<script>export default { save() { this.$emit() } }</script>'),
    forbidden,
  )
})

test('event rules ignore literal text, strings and comments', () => {
  const source = page(
    `// $emit()
const label = '$emit'`,
    `<button @click="log('$emit')">{{ label }} $emit</button>`,
  )

  assert.match(generate(source), /\$emit/)
  checkSource('Widget.vue', page("const emit = defineEmits(['save'])", `<button @click="emit('save')"/>`))
})

test('marked functions and arrows can reference a shared helper', () => {
  const source = page(
    `import { ref } from 'vue'
const count = ref(0)
function twice(n: number) { return n * 2 }
const edit = $clientOnly(function () { count.value = twice(count.value) })
const click = $clientOnly(() => setTimeout(edit, 1))`,
    '<button @click.stop="click()">{{ twice(count) }}</button>',
  )

  assert.match(project(source).source, /function twice/)
  assert.doesNotMatch(generate(source), /setTimeout|edit/)
})

test('the compiler reports the complete path from a computed value to a browser function', () => {
  const source = page(
    `import { computed } from 'vue'
const increment = $clientOnly(() => 1)
function helper() { return increment() }
const total = computed(() => helper())`,
    '<button @click="increment">{{ total }}</button>',
  )

  assert.throws(
    () => generate(source),
    /Page.go.vue:4:\d+: Browser-only binding increment.*template → total → helper → increment/,
  )
})

test('unmarked functions used by both handlers and the renderer must still be pure', () => {
  const source = page(
    `import { ref, computed } from 'vue'
const count = ref(0)
function edit() { return ++count.value }
const total = computed(() => edit())`,
    '<button @click="edit">{{ total }}</button>',
  )

  assert.throws(() => generate(source), /Shared data is read-only[\s\S]+SSR path template → total → edit/)
})

for (const template of [
  '<p>{{ value }}</p>',
  '<div :key="value"/>',
  '<div v-if="value"/>',
  '<div v-bind="value"/>',
  '<button @[value]="click"/>',
  '<slot :name="value"/>',
  '<div v-for="item in value">{{ item }}</div>',
  '<div v-if="value" v-for="value in others">{{ value }}</div>',
]) {
  test('render dependency ' + template + ' cannot use a browser binding', () => {
    assert.throws(() => project(page('const value = window.name', template)), /template → value/)
  })
}

test('loop and callback parameters shadow browser names', () => {
  const source = page(
    `const item = window.name
const save = $clientOnly(() => { alert(item) })
const items = ['hello']
const names = items.filter(item => item.length > 0)`,
    '<div v-for="item in names">{{ item }}</div>',
  )

  assert.doesNotMatch(project(source).source, /window/)
})

test('browser data can feed ClientOnly content and cannot feed the fallback', () => {
  const script = `import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
const title = window.name`
  const wrapper = text =>
    page(script, `<ClientOnly><div>{{ title }}</div><template #fallback><p>${text}</p></template></ClientOnly>`)
  assert.doesNotMatch(generate(wrapper('waiting')), /window|title/)
  assert.throws(() => generate(wrapper('{{ title }}')), /template → title/)
})

test('a renamed browser export cannot be used by SSR', () => {
  const source = page("import { send as submit } from './helpers.go'", '<p>{{ submit() }}</p>')
  assert.throws(
    () =>
      compile({
        packageName: 'demo',
        components: { Page: { filename: 'Page.go.vue', source } },
        modules: { 'helpers.go.ts': 'export const send = $clientOnly(() => window.name)' },
      }),
    /Browser-only binding submit.*template → submit/,
  )
})

test('ordinary initializers follow transitive uses, including inline events', () => {
  const script = 'const data = window.name\nconst initial = data'
  const source = page(script, '<button @click="log(initial)"/>')

  assert.doesNotMatch(project(source).source, /window|initial|data/)
  assert.doesNotMatch(generate(source), /window|initial|data/)
  assert.throws(
    () => generate(page(script, '<button @click="log(initial)">{{ initial }}</button>')),
    /template → initial → data → window/,
  )
})

test('a destructured composable follows all of its consumers as one declaration', () => {
  const script = `import { useTools } from './tools.client'
const { active, run: start } = useTools()
const click = $clientOnly(() => { start() })`
  const source = page(script, '<button @click="click"/>')

  assert.doesNotMatch(project(source).source, /tools\.client|useTools|active|start/)
  assert.doesNotMatch(generate(source), /useTools/)
  assert.throws(
    () => project(page(script, '<button @click="click">{{ active }}</button>')),
    /shared code cannot import client-only/,
  )
})

test('defineProps remains part of SSR even if only browser handlers read it', () => {
  const source = page('const props = defineProps<{ title: string }>()', '<button @click="log(props.title)"/>')
  assert.match(project(source).source, /defineProps/)
  assert.match(generate(source), /Title\s+string/)
})

test('require an explicit macro for a browser function even if only events call it', () => {
  assert.throws(
    () => generate(page('function save() { window.print() }', '<button @click="save"/>')),
    /Browser global window/,
  )
})

test('the macro is unavailable in templates, plain Vue files and platform modules', () => {
  for (const [file, source] of [
    ['Page.go.vue', page('', '<button @click="$clientOnly(() => {})"/>')],
    ['Widget.vue', page('const click = $clientOnly(() => {})', '<button @click="click"/>')],
    ['handler.client.ts', 'const click = $clientOnly(() => {})'],
  ]) {
    assert.throws(() => checkSource(file, source), /\$clientOnly requires one inline function/)
  }
})

for (const [script, reason] of [
  [
    "import { readFile as read } from 'node:fs'; const load = $clientOnly(() => { read() })",
    /client code cannot import server-only/,
  ],
  ["const load = $clientOnly(async () => { await import('./data.server') })", /client code cannot import server-only/],
  ['const emit = defineEmits(["change"])', /type-only declaration/],
  ['const data = await read(); const f = $clientOnly(() => { use(data) })', /suspend shared setup/],
  ['const data = (await read()).value; const f = $clientOnly(() => { use(data) })', /suspend shared setup/],
  ['const $data = new Map()', /Constructor calls/],
  ['const data$ = 0', /trailing \$ marker/],
  ['function edit$() {}', /trailing \$ marker/],
  ['function click() { $clientOnly() }', /requires one inline function/],
  ['$clientOnly(() => {})', /requires one inline function/],
  ['const click = $clientOnly()', /requires one inline function/],
  ['const click = $clientOnly(1)', /requires one inline function/],
  ['const click = $clientOnly(save)', /requires one inline function/],
  ['const click = $clientOnly(() => {}, () => {})', /requires one inline function/],
  ['let click = $clientOnly(() => {})', /separate const/],
  ['const click = $clientOnly(() => {}), data = 1', /separate const/],
  ['const { click } = $clientOnly(() => {})', /separate const/],
  ['const click = $clientOnly(() => $clientOnly(() => {}))', /separate const/],
  ['function helper() { const click = $clientOnly(() => {}) }', /separate const/],
  ['function $clientOnly() {}', /separate const/],
  ['const alias = $clientOnly', /separate const/],
]) {
  test('browser boundaries reject ' + script, () => {
    assert.throws(() => generate(page(script, '<p/>')), reason)
  })
}

const widget = `import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'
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
  ['const alias = Editor', '<ClientOnly><Editor/></ClientOnly>'],
  ['const show = $clientOnly(() => { return Editor })', '<ClientOnly><Editor/></ClientOnly>'],
]) {
  test('plain Vue imports require a static tag in ClientOnly ' + extra + template, () => {
    assert.throws(() => generate(page(widget + '\n' + extra, template)), /ClientOnly default slot/)
  })
}

const lazyWidget = widget.replace(
  "import Editor from './Editor.vue'",
  "import { defineAsyncComponent as lazy } from 'vue'\nconst Editor = lazy(() => import('./Editor.vue'))",
)

test('a browser-only async component keeps its import out of both server renderers', () => {
  const source = page(lazyWidget, '<ClientOnly><Editor/><template #fallback>Offline</template></ClientOnly>')
  const { source: reference, clientSource, clientImports } = project(source)

  assert.match(clientSource, /import\('\.\/Editor\.vue'\)/)
  assert.ok(clientImports.has('./Editor.vue'))
  assert.doesNotMatch(reference, /Editor|defineAsyncComponent/)
  assert.match(generate(source), /Offline/)
  assert.doesNotMatch(generate(source), /Editor/)
})

test('an async shared component uses the native renderer with its props and slots', () => {
  const source = page(
    "import { defineAsyncComponent } from 'vue'\nconst Panel = defineAsyncComponent(() => import('./Details.go.vue'))",
    '<Panel label="Ready"><i>Content</i></Panel>',
  )
  const go = compile({
    packageName: 'demo',
    components: {
      Page: { filename: 'Page.go.vue', source },
      Details: {
        filename: 'Details.go.vue',
        source: page('defineProps<{label:string}>()', '<h2>{{ label }}</h2><slot/>'),
      },
    },
  })

  assert.match(go, /renderDetailsWith\(out, &DetailsProps\{Label:/)
  assert.match(go, /"Ready"/)
  assert.match(go, /Content/)
  const { source: reference, clientSource } = project(source)
  for (const output of [reference, clientSource]) {
    assert.match(output, /import Panel from "\.\/Details\.go\.vue"/)
    assert.doesNotMatch(output, /defineAsyncComponent\(/)
  }
})

test('a shared file used only inside ClientOnly still loads on demand', () => {
  const script = lazyWidget.replace('./Editor.vue', './Editor.go.vue')
  const { source: reference, clientSource } = project(page(script, '<ClientOnly><Editor/></ClientOnly>'))

  assert.match(clientSource, /lazy\(\(\) => import\('\.\/Editor\.go\.vue'\)\)/)
  assert.doesNotMatch(reference, /Editor|defineAsyncComponent/)
})

test('browser-only async components require a ClientOnly default slot', () => {
  assert.throws(() => project(page(lazyWidget, '<Editor/>')), /ClientOnly default slot/)
  assert.throws(
    () => project(page(lazyWidget, '<ClientOnly><template #fallback><Editor/></template></ClientOnly>')),
    /ClientOnly default slot/,
  )
})

test('async components require a literal loader without delayed hydration', () => {
  const imports = "import { defineAsyncComponent as lazy, hydrateOnVisible } from 'vue'\n"
  for (const call of [
    "lazy({ loader: () => import('./Details.go.vue'), hydrate: hydrateOnVisible() })",
    'lazy(() => import(path))',
  ]) {
    assert.throws(() => project(page(imports + 'const Panel = ' + call, '<Panel/>')), /relative Vue file/)
  }
})

test('a same-named local wrapper cannot authorize plain Vue components', () => {
  const fake = widget.replace('@go-ssr/runtime/ClientOnly.go.vue', './ClientOnly.go.vue')
  assert.throws(() => generate(page(fake, '<ClientOnly><Editor/></ClientOnly>')), /ClientOnly default slot/)
})

const browserLabel = 'export const label = $clientOnly((s: string) => s)'
const sharedLabel = 'export const label = (s: string) => s'
const labelPage = page("import { label } from './helpers.go'", "<b>{{ label('Hi') }}</b>")

test('editing a browser-only export replaces its previous classification', () => {
  const graph = boundaryGraph()
  const update = source => checkSource('src/helpers.go.ts', source, undefined, graph)
  update(browserLabel)
  update(sharedLabel)

  checkSource('src/App.go.vue', labelPage, undefined, graph)
  assert.throws(() => update(browserLabel), /Browser-only binding label/)
  update(sharedLabel)
})

test('removing an importer retains the other file reading the same export', () => {
  const graph = boundaryGraph()
  const update = () => checkSource('src/helpers.go.ts', browserLabel, undefined, graph)
  checkSource('src/A.go.vue', labelPage, undefined, graph)
  checkSource('src/B.go.vue', labelPage, undefined, graph)

  graph.invalidate('src/B.go.vue')
  assert.throws(update, /A.go.vue/)
  checkSource('src/A.go.vue', '<template><b/></template>', undefined, graph)
  update()
})

test('a Pinia ID can move after a store is edited or deleted', () => {
  const graph = boundaryGraph()
  const store = id => `import { defineStore } from 'pinia'
    import { ref } from 'vue'
    export const useCounterStore = defineStore('${id}', () => {
      const count = ref(0)
      return { count }
    })`
  const update = (file, id) => checkSource('src/stores/' + file + '.go.ts', store(id), undefined, graph)
  update('first', 'counter')
  assert.throws(() => update('second', 'counter'), /Duplicate Pinia store ID/)
  update('first', 'next')
  update('second', 'counter')

  graph.invalidate('src/stores/second.go.ts')
  update('third', 'counter')
})
