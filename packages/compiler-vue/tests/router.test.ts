import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'

const record = "{ name: 'book', path: '/books/:id', component: Book, props: true }"

const generate = (records = record, target = "{ name: 'book', params: { id: '1' } }", view = '<RouterView/>') => {
  return compile({
    packageName: 'demo',
    modules: {
      'src/router.go.ts': `import type { RouteRecordRaw } from 'vue-router'
      import Book from './Book.go.vue'
      export const routes: RouteRecordRaw[] = [${records}]`,
    },
    components: {
      App: {
        filename: 'src/App.go.vue',
        source: `<script setup lang="ts">
        import { RouterLink, RouterView } from 'vue-router'
      </script><template><div><RouterLink :to="${target}">Open</RouterLink>${view}</div></template>`,
      },
      Book: {
        filename: 'src/Book.go.vue',
        source: `<script setup lang="ts">
        defineProps<{id: string}>()
      </script><template><h1>{{ id }}</h1></template>`,
      },
    },
  })
}

test('the route table supplies typed page props and link destinations', () => {
  const code = generate()
  assert.match(code, /func MatchRoute/)
  assert.match(code, /ID: out.Route.Params\["id"\]/)
  assert.match(code, /out.RouterLink\("book"/)
})

test('unsupported routes and invalid props fail at compilation', () => {
  assert.throws(() => generate(record, undefined, '<RouterView name="other"/>'), /Named RouterView/)
  assert.throws(() => generate(record, "{ name: 'book', params: { id: '' } }"), /Empty RouterLink param/)
  assert.throws(
    () => generate(record + ",{name: 'home', component: Book, path: '/'}", "{ name: 'book' }"),
    /Missing RouterLink param/,
  )
  assert.throws(() => generate(record + ',' + record), /unique literal route name/)
  assert.throws(
    () => generate(record + ",{ name: 'other', path: '/books/:slug', component: Book }"),
    /Ambiguous route paths/,
  )
  assert.throws(() => generate(record.replace(':id', ':id?')), /Expected string, got string\|undefined/)
  assert.throws(() => generate(record.replace(':id', ':id(abc)')), /unique route parameters/)
  assert.throws(() => generate(record.replace(':id', ':id/:id')), /unique route parameters/)
  assert.throws(() => generate(record.replace(':id', ':slug'), "{ name: 'book' }"), /Missing props for Book: id/)
  assert.throws(() => generate(record.replace('true', 'false')), /Missing props/)
  assert.throws(() => generate(record.replace('true', 'true, children: build()')), /static children array/)
  assert.throws(() => generate(record, "{ name: 'other' }"), /known literal route name/)
  assert.throws(() => generate(record, "{ name: 'book', params: { slug: 'x' } }"), /RouterLink params/)
  assert.throws(() => generate(record, "{ name: 'book', params: { id: 1 } }"), /Expected string/)
})

test('explicit child routes use relative paths and render through the parent outlet', () => {
  const code = compile({
    packageName: 'demo',
    modules: {
      'src/router.go.ts': `import type { RouteRecordRaw } from 'vue-router'
      import Layout from './Layout.go.vue'
      import Book from './Book.go.vue'
      export const routes: RouteRecordRaw[] = [
        { name: 'library', path: '/library', component: Layout, children: [
          { name: 'list', path: '', component: Book, props: true },
          { name: 'book', path: 'books/:id?', component: Book, props: true },
          { name: 'missing', path: ':id(.*)', component: Book, props: true },
        ] }
      ]`,
    },
    components: {
      App: {
        filename: 'src/App.go.vue',
        source: `<script setup lang="ts">import { RouterView } from 'vue-router'</script>
        <template><RouterView/></template>`,
      },
      Layout: {
        filename: 'src/Layout.go.vue',
        source: `<script setup lang="ts">
        import { RouterLink, RouterView } from 'vue-router'
      </script><template><main><RouterLink :to="{ name: 'book' }">Books</RouterLink><RouterView/></main></template>`,
      },
      Book: {
        filename: 'src/Book.go.vue',
        source: `<script setup lang="ts">defineProps<{ id?: string }>()</script>
        <template><p>{{ id ?? 'default' }}</p></template>`,
      },
    },
  })

  assert.match(code, /Segments: \[\]string\{"library", "books", ":id\?"\}/)
  assert.match(code, /ID: out.Route.Optional\("id"\)/)
  assert.match(code, /case "list", "library", "book", "missing":\s*renderLayoutWith/)
})
