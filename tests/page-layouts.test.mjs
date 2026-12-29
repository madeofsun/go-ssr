import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { vueGo } from '@go-ssr/platform-vue/vite'
import { stateScripts } from '@go-ssr/platform-vue/server'

const sample = new URL('../samples/playground/', import.meta.url)
const fromSample = createRequire(new URL('package.json', sample))
const app = `<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { Layout, Page } from '@go-ssr/platform-vue'
</script><template>
  <main>
    <nav>
      <RouterLink :to="{ name: 'catalog-index' }">Catalog</RouterLink>
      <RouterLink :to="{ name: 'item', params: { id: 'one' } }">One</RouterLink>
      <RouterLink :to="{ name: 'item', params: { id: 'two' } }">Two</RouterLink>
      <RouterLink :to="{ name: 'saved' }">Saved</RouterLink>
      <RouterLink :to="{ name: 'outside' }">Outside</RouterLink>
    </nav>
    <Layout><Page data-page /></Layout>
  </main>
</template><style scoped>.catalog { padding: 1px; }</style>`
const layout = `<script setup lang="ts">
import { ref } from 'vue'
const changes = ref(0)
</script><template>
  <section class="catalog"><button @click="changes++">Layout {{ changes }}</button><slot /></section>
</template><style scoped>:slotted(article) { color: rgb(10, 20, 30); }</style>`
const item = `<script setup lang="ts">
import { ref } from 'vue'
import { loadItem } from '../../../item.go'
definePage({ name: 'item', props: true, meta: { layout: 'default', key: 'path', access: { role: 'reader' } } })
const props = defineProps<{ id: string }>()
const title = await loadItem(props.id)
const changes = ref(0)
</script><template>
  <article><h1>{{ title }}</h1><button @click="changes++">Item clicks {{ changes }}</button></article>
</template>`
const saved = `<script setup lang="ts">
import { ref } from 'vue'
import { loadItem } from '../../item.go'
definePage({ name: 'saved', meta: { layout: 'default', key: 'fullPath', keepAlive: true } })
const title = await loadItem('saved')
const changes = ref(0)
</script><template><article><h1>{{ title }}</h1><button @click="changes++">Saved clicks {{ changes }}</button></article></template>`
const outside = `<script setup lang="ts">
definePage({ name: 'outside', meta: { layout: false } })
</script><template><h1>Outside</h1></template>`
const loader = `import { Routine } from '@go-ssr/runtime/async'
export async function loadItem(id: string) {
  await Routine.sleep(10)
  return 'Item ' + id
}`

const fixture = t => {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), 'go-ssr-layouts-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = pathToFileURL(directory + '/')
  const write = (filename, source) => {
    const path = join(directory, filename)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, source)
    return path
  }
  symlinkSync(new URL('node_modules/', sample), join(directory, 'node_modules'), 'dir')
  write('package.json', '{"type":"module"}')
  write('src/App.go.vue', app)
  write('src/layouts/default.go.vue', layout)
  write('src/pages/(catalog)/items/[id].go.vue', item)
  write('src/pages/(catalog)/saved.go.vue', saved)
  write(
    'src/pages/(catalog)/index.go.vue',
    `<script setup lang="ts">
    definePage({ name: 'catalog-index' })
  </script><template><h1>Catalog</h1></template>`,
  )
  write('src/pages/outside.go.vue', outside)
  write('src/item.go.ts', loader)
  write('index.html', '<div id="app"></div><script type="module" src="/entry-client.ts"></script>')
  write(
    'app.ts',
    `import { defineApp } from '@go-ssr/platform-vue'
    import { routes } from 'vue-router/auto-routes'
    import App from './src/App.go.vue'
    export const app = defineApp({ root: App, routes, middleware: {} })`,
  )
  write(
    'entry-client.ts',
    `import { app } from './app'
    await app.mount()`,
  )
  write(
    'entry-server.ts',
    `import { app } from './app'
    import { renderPage } from '@go-ssr/platform-vue/server'
    export const render = async (target: string) => (await renderPage(await app.navigate(target))).html`,
  )
  return { root, write }
}

test('implicit and explicit default layouts hydrate, preserve state across page keys, and restore cached pages through history', async t => {
  const { root, write } = fixture(t)
  const { build } = await import(pathToFileURL(fromSample.resolve('vite')))
  const { compile } = await import(pathToFileURL(fromSample.resolve('@go-ssr/compiler-vue')))
  const { scanPages } = await import(pathToFileURL(fromSample.resolve('@go-ssr/compiler-vue/routing')))
  const pages = await scanPages({ root })
  const generated = compile({
    packageName: 'main',
    root,
    pages,
    modules: { 'src/item.go.ts': loader },
    components: { App: { filename: 'src/App.go.vue', source: app } },
  })
  const main = write(
    'main.go',
    `package main
import ("context"; "encoding/json"; "os"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
func main() {
  for _, path := range os.Args[1:] {
    out := ssr.Buffer{Route: MatchRoute(path)}
    out.SetRequest(context.Background(), nil)
    renderApp(&out)
    if err := out.Err(); err != nil { panic(err) }
    if err := json.NewEncoder(os.Stdout).Encode(map[string]any{"html": out.String(), "setup": out.SetupData()}); err != nil { panic(err) }
  }
}`,
  )
  const paths = ['/', '/items/one', '/items/two', '/saved', '/outside']
  const native = execFileSync('go', ['run', main, write('generated.go', generated), ...paths], { encoding: 'utf8' })
  const rendered = new Map(
    native
      .trim()
      .split('\n')
      .map((line, index) => [paths[index], JSON.parse(line)]),
  )

  const options = { root, precompress: false, clientEntry: '/entry-client.ts' }
  await build({ ...vueGo(options), logLevel: 'silent', configFile: false })
  await build({
    ...vueGo(options),
    logLevel: 'silent',
    configFile: false,
    build: { ssr: 'entry-server.ts', outDir: 'dist/server' },
  })
  const { render } = await import(new URL('dist/server/entry-server.js', root))
  for (const [path, { html }] of rendered) assert.equal(html, await render(path), path)
  const shell = readFileSync(new URL('dist/client/index.html', root), 'utf8')
  const assets = JSON.parse(readFileSync(new URL('dist/client/route-assets.json', root), 'utf8'))
  const layoutStyle = assets.item.styles.find(file => assets.saved.styles.includes(file))
  assert.ok(layoutStyle, 'the matched layout stylesheet belongs to the page')
  assert.ok(!shell.includes(layoutStyle))
  assert.ok(!assets.outside.styles.includes(layoutStyle))

  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const issues = []
  page.on('pageerror', error => issues.push(error.message))
  page.on('console', message => {
    if (['error', 'warning'].includes(message.type())) issues.push(message.text())
  })
  await page.addInitScript(() =>
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') {
        window.initialLayout = document.querySelector('.catalog')
        window.initialPage = document.querySelector('article')
      }
    }),
  )
  await page.route('http://layouts.test/**', async request => {
    const { pathname } = new URL(request.request().url())
    if (pathname.startsWith('/__static/')) {
      await request.fulfill({ path: new URL('dist/client' + pathname, root).pathname })
      return
    }
    const { html, setup } = rendered.get(pathname)
    const body = shell.replace(
      '<div id="app"></div>',
      `<div id="app">${html}</div>${stateScripts({}, undefined, setup)}`,
    )
    await request.fulfill({ contentType: 'text/html', body })
  })
  await page.goto('http://layouts.test/items/one')
  await page.waitForFunction(() => !!document.querySelector('#app').__vue_app__)
  assert.ok(await page.evaluate(() => window.initialPage === document.querySelector('article')))
  assert.equal(await page.locator('article').getAttribute('data-page'), '')
  assert.equal(await page.locator('article').evaluate(el => getComputedStyle(el).color), 'rgb(10, 20, 30)')

  await page.getByRole('button', { name: 'Layout 0' }).click()
  await page.getByRole('button', { name: 'Item clicks 0' }).click()
  await page.getByRole('link', { name: 'Two' }).click()
  await page.getByRole('heading', { name: 'Item two' }).waitFor()
  await page.getByRole('button', { name: 'Item clicks 0' }).waitFor()
  assert.ok(await page.evaluate(() => window.initialPage !== document.querySelector('article')))
  assert.equal(await page.locator('article').evaluate(el => getComputedStyle(el).color), 'rgb(10, 20, 30)')

  await page.getByRole('link', { name: 'Saved' }).click()
  await page.getByRole('button', { name: 'Saved clicks 0' }).click()
  await page.getByRole('link', { name: 'One' }).click()
  await page.getByRole('heading', { name: 'Item one' }).waitFor()
  await page.goBack()
  await page.getByRole('button', { name: 'Saved clicks 1' }).waitFor()
  await page.goForward()
  await page.getByRole('heading', { name: 'Item one' }).waitFor()
  await page.getByRole('button', { name: 'Layout 1' }).waitFor()
  assert.ok(await page.evaluate(() => window.initialLayout === document.querySelector('.catalog')))

  await page.goBack()
  await page.getByRole('button', { name: 'Saved clicks 1' }).waitFor()
  await page.evaluate(() =>
    document.getElementById('app').__vue_app__.config.globalProperties.$router.push('?tab=recent'),
  )
  await page.getByRole('button', { name: 'Saved clicks 0' }).click()
  await page.getByRole('button', { name: 'Saved clicks 1' }).click()
  await page.goBack()
  await page.getByRole('button', { name: 'Saved clicks 1' }).waitFor()
  await page.goForward()
  await page.getByRole('button', { name: 'Saved clicks 2' }).waitFor()

  await page.getByRole('link', { name: 'Outside' }).click()
  await page.getByRole('heading', { name: 'Outside' }).waitFor()
  assert.equal(await page.locator('.catalog').count(), 0)
  assert.deepEqual(issues, [])
})
