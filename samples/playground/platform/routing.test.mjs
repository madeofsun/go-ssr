import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compile, compileFiles, writeGenerated } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'

const project = t => {
  const root = mkdtempSync(join(tmpdir(), 'vue-pages-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))

  const page = (name, source = '<template><p>Page</p></template>') => {
    const file = join(root, 'src/pages', name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, source)
    return file
  }

  return { root, page }
}

test('Vue Router discovers Go pages and derives page paths, types and native output together', async t => {
  const { root, page } = project(t)
  page('index.go.vue')
  page('widget.vue')
  page(
    'catalog/[id].go.vue',
    `<route lang="json">{"name":"item","props":true}</route>
    <script setup lang="ts">defineProps<{ id: string }>()</script>
    <template><h1>{{ id }}</h1></template>`,
  )

  const types = join(root, '.go-ssr/typed-router.d.ts')
  const output = join(root, '.go-ssr/go')
  const options = {
    packageName: 'vueApp',
    importPath: 'example/.go-ssr/go',
    components: {
      App: {
        filename: 'src/App.go.vue',
        source: `<script setup lang="ts">import { RouterView } from 'vue-router'</script>
        <template><main><RouterView/></main></template>`,
      },
    },
  }
  const pages = await scanPages({ root, check: true })

  assert.equal(existsSync(types), false)
  assert.deepEqual(
    pages.routes.map(r => [r.name, r.segments, r.props]),
    [
      ['/', [], false],
      ['item', ['catalog', ':id'], true],
    ],
  )

  const initial = compileFiles({ ...options, pages })
  assert.match(initial.get('App.vue.go'), /ID: out.Route.Params\["id"\]/)
  assert.match(initial.get('pages/catalog/param_id.vue.go'), /Source: src\/pages\/catalog\/\[id\]\.go\.vue/)
  assert.match(initial.get('router.go'), /"catalog", ":id"/)

  writeGenerated(output, initial)

  const added = page('catalog/info/details.go.vue')
  const changed = compileFiles({ ...options, pages: await scanPages({ root }) })

  assert.match(readFileSync(types, 'utf8'), /'\/catalog\/info\/details'/)
  assert.throws(() => writeGenerated(output, changed, { check: true }), /Stale Go source: .*router.go/)
  writeGenerated(output, changed)
  renameSync(added, join(dirname(added), 'summary.go.vue'))
  const renamed = compileFiles({ ...options, pages: await scanPages({ root }) })
  writeGenerated(output, renamed)

  assert.equal(existsSync(join(output, 'pages/catalog/info/details.vue.go')), false)
  assert.equal(existsSync(join(output, 'pages/catalog/info/summary.vue.go')), true)
  assert.doesNotMatch(readFileSync(types, 'utf8'), /'\/catalog\/info\/details'/)
})

test('pathless groups organize pages without adding URL segments or rendered outlet depths', async t => {
  const { root, page } = project(t)
  page(
    'shelf.go.vue',
    `<script setup lang="ts">import { RouterView } from 'vue-router'</script>
    <template><section><RouterView /></section></template>`,
  )
  page('shelf/(books)/index.go.vue')
  page('shelf/(books)/(detail)/[id].go.vue')

  const pages = await scanPages({ root })
  const book = pages.routes.find(route => route.file.endsWith('/[id].go.vue'))
  const index = pages.routes.find(route => route.file.endsWith('/index.go.vue'))
  const shelf = pages.routes.find(route => route.file === 'src/pages/shelf.go.vue')
  assert.deepEqual(book.segments, ['shelf', ':id'])
  assert.deepEqual(index.segments, ['shelf'])
  assert.deepEqual(book.ancestors, [shelf.name])
  assert.deepEqual(index.ancestors, book.ancestors)

  const files = compileFiles({ packageName: 'vueApp', importPath: 'example/.go-ssr/go', pages })
  assert.ok(files.has('pages/shelf/group_books/group_detail/param_id.vue.go'))
  assert.match(files.get('pages/shelf.vue.go'), /RenderPageShelfGroupBooksGroupDetailParamIdWith/)

  page('shelf/(duplicates)/[item].go.vue')
  await assert.rejects(scanPages({ root }), /Ambiguous route paths/)
})

test('unsupported page conventions fail before emitting Go routes', async t => {
  for (const [filename, source, error] of [
    ['item-[id].go.vue', undefined, /Unsupported page segment/],
    ['[id]/[id].go.vue', undefined, /unique route parameters/],
    [
      'index.go.vue',
      '<route lang="json">{"path":"/elsewhere"}</route><template><p/></template>',
      /Only a literal name/,
    ],
    ['section/[id].go.vue', undefined, /Ambiguous route paths/],
  ]) {
    const { root, page } = project(t)
    page('section/[slug].go.vue')
    page(filename, source)
    await assert.rejects(scanPages({ root }), error)
  }
})

test('compiled outlets, params and links agree with Vue SSR across the page tree', async t => {
  const { root, page } = project(t)
  const sfc = (template, script = '') => `<script setup lang="ts">
    import { RouterLink, RouterView } from 'vue-router'
    ${script}
  </script><template>${template}</template>`

  const route = (file, name, path, template, props = {}, children = []) => {
    const types = Object.entries(props)
      .map(([key, type]) => `${key}: ${type}`)
      .join('; ')
    const script = types ? `defineProps<{ ${types} }>()` : ''
    const config = { name, props: !!types }
    page(file + '.go.vue', `<route lang="json">${JSON.stringify(config)}</route>${sfc(template, script)}`)
    const keys = Object.keys(props).map(key => key.replace('?', ''))
    return { ...config, path, component: { props: keys, template }, children }
  }

  // The reference uses explicit records, independent of the file scanner.
  const routes = [
    route('docs', 'docs', '/docs', '<section><RouterView/></section>', { 'topic?': 'string' }, [
      route('docs/index', 'home', '', '<p>Index</p>'),
      route('docs/guide', 'guide', 'guide', '<article><RouterView/></article>', {}, [
        route('docs/guide/new', 'new', 'new', '<b>New</b>'),
        route('docs/guide/[id]', 'detail', ':id', '<p>{{ id }}</p>', { id: 'string' }),
      ]),
      route('docs/help/[[topic]]', 'help', 'help/:topic?', "<p>{{ topic ?? 'default' }}</p>", { 'topic?': 'string' }),
      route('docs/[...rest]', 'missing', ':rest(.*)', '<p>{{ rest }}</p>', { rest: 'string' }),
    ]),
    route(
      'files/[[...parts]]+',
      'files',
      '/files/:parts(.*)*',
      '<p><i v-for="part in (parts ?? [])" :key="part">{{ part }}</i></p>',
      { 'parts?': 'readonly string[]' },
    ),
    route('archive/[[...suffix]]', 'archive', '/archive/:suffix(.*)?', "<p>{{ suffix ?? 'all' }}</p>", {
      'suffix?': 'string',
    }),
    route(
      'trail/[...steps]+',
      'trail',
      '/trail/:steps(.*)+',
      '<p><i v-for="step in steps" :key="step">{{ step }}</i></p>',
      { steps: 'readonly string[]' },
    ),
    route('tags/[[tags]]+', 'tags', '/tags/:tags*', '<p><i v-for="tag in (tags ?? [])" :key="tag">{{ tag }}</i></p>', {
      'tags?': 'readonly string[]',
    }),
    route('browse/[ids]+', 'browse', '/browse/:ids+', '<p><i v-for="id in ids" :key="id">{{ id }}</i></p>', {
      ids: 'readonly string[]',
    }),
    {
      path: '/:locale?',
      children: [
        route('[[locale]]/search', 'search', 'search', "<p>{{ locale ?? 'any' }}</p>", { 'locale?': 'string' }),
      ],
    },
    route('[...all]', 'fallback', '/:all(.*)', '<p>{{ all }}</p>', { all: 'string' }),
  ]
  const template = `<main>
    <RouterLink :to="{ name: 'search' }">Local search</RouterLink>
    <RouterLink :to="{ name: 'search', params: { locale: null } }">Search</RouterLink>
    <RouterLink :to="{ name: 'home' }">Index</RouterLink>
    <RouterLink :to="{ name: 'guide' }">Guide</RouterLink>
    <RouterLink :to="{ name: 'help' }">Help</RouterLink>
    <RouterLink :to="{ name: 'help', params: { topic: 'a/b' } }">Topic</RouterLink>
    <RouterLink :to="{ name: 'missing', params: { rest: 'x/y' } }">Missing</RouterLink>
    <RouterLink :to="{ name: 'files', params: { parts: ['a/b', 'c'] } }">Parts</RouterLink>
    <RouterView/>
  </main>`
  // Move the guide's outlet to an ordinary component on the Go side.
  // This must render exactly like the inline outlet on the reference side.
  page(
    'docs/guide.go.vue',
    `<route lang="json">{"name":"guide"}</route>
    ${sfc('<GuideFrame/>', "import GuideFrame from '../../components/GuideFrame.go.vue'")}`,
  )
  const pages = await scanPages({ root, check: true })
  const options = {
    pages,
    components: {
      App: { filename: 'src/App.go.vue', source: sfc(template) },
      GuideFrame: { filename: 'src/components/GuideFrame.go.vue', source: sfc('<article><RouterView/></article>') },
    },
  }
  const output = compileFiles({ ...options, packageName: 'vueApp', importPath: 'example/.go-ssr/go' })

  for (const file of [
    'docs/guide.vue.go',
    'docs/help/optional_param_topic.vue.go',
    'docs/catchall_rest.vue.go',
    'files/optional_list_catchall_parts.vue.go',
    'browse/list_param_ids.vue.go',
    'optional_param_locale/search.vue.go',
  ]) {
    assert.ok(output.has('pages/' + file), file)
  }

  const paths = [
    '/',
    '/docs',
    '/docs/',
    '/docs/guide',
    '/docs/guide/new',
    '/docs/guide/a%2Fb',
    '/docs/guide/new/extra',
    '/docs/help',
    '/docs/help/a%2Fb',
    '/docs/help/',
    '/docs/x/y',
    '/docs/%3Cb%3E/%E2%9C%93',
    '/Docs/guide',
    '/files',
    '/files/a%2Fb/c',
    '/files/a/b/c',
    '/browse/one',
    '/browse/a/b%2Fc',
    '/search',
    '/en/search',
    '/a/b/search',
    '/archive',
    '/archive/',
    '/archive/a/b',
    '/trail/',
    '/trail/a%2Fb/c',
    '/tags',
    '/tags/a/b',
  ]
  const generated = join(root, 'generated.go')
  const runner = join(root, 'main.go')
  writeFileSync(generated, compile({ ...options, packageName: 'main' }))
  writeFileSync(
    runner,
    `package main
    import ("encoding/json"; "os"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
    func main() {
      enc := json.NewEncoder(os.Stdout)
      for _, path := range os.Args[1:] {
        out := ssr.Buffer{Route: MatchRoute(path)}
        renderApp(&out)
        if err := enc.Encode(out.String()); err != nil { panic(err) }
      }
    }`,
  )
  const html = execFileSync('go', ['run', runner, generated, ...paths], { encoding: 'utf8' })
    .trim()
    .split('\n')

  for (const [i, path] of paths.entries()) {
    const router = createRouter({ routes, history: createMemoryHistory(), strict: true, sensitive: true })
    const app = createSSRApp({ template }).use(router)
    await router.push(path)
    await router.isReady()
    assert.equal(JSON.parse(html[i]), await renderToString(app), path)
  }
})

test('page metadata accepts static values and checks layouts during discovery', async t => {
  const { root, page } = project(t)
  const writeMeta = meta =>
    page(
      'index.go.vue',
      `<script setup lang="ts">
    definePage({ meta: ${meta} })
  </script><template><h1>Books</h1></template>`,
    )

  writeMeta("{ layout: 'library', access: { roles: ['reader'], public: false }, order: -1 }")
  await assert.rejects(scanPages({ root }), /index.go.vue:.*Unknown layout library/)

  page('../layouts/library.go.vue', '<template><main><slot /></main></template>')
  const pages = await scanPages({ root })
  assert.deepEqual(pages.routes[0].meta, { layout: 'library', access: { roles: ['reader'], public: false }, order: -1 })

  writeMeta("{ layout: false, key: 'path', keepAlive: true }")
  const [unwrapped] = (await scanPages({ root })).routes
  assert.deepEqual(unwrapped.meta, { layout: false, key: 'path', keepAlive: true })
  assert.equal(unwrapped.layout, undefined)

  writeMeta("{ key: 'id' }")
  await assert.rejects(scanPages({ root }), /Use false, "path" or "fullPath"/)
  writeMeta("{ keepAlive: 'true' }")
  await assert.rejects(scanPages({ root }), /Use a boolean for page keepAlive/)

  for (const invalid of ['location.hash', '() => true', 'undefined', 'Infinity', '[,]', '{ ...extra }']) {
    writeMeta(`{ access: ${invalid} }`)
    await assert.rejects(scanPages({ root }), /serializable|dynamic prop/)
  }
})
