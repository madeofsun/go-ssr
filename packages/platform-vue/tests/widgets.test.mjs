import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { compile, vueGoBoundaries } from '@go-ssr/compiler-vue'

const fixture = new URL('./fixtures/widgets/', import.meta.url)
const native = t => {
  const sources = ['App', 'Counter'].map(name => {
    const filename = name + '.go.vue'
    return [name, { filename, source: readFileSync(new URL(filename, fixture), 'utf8') }]
  })
  const views = compile({ packageName: 'main', components: Object.fromEntries(sources) })
  const dir = mkdtempSync(join(tmpdir(), 'widget-native-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const mainFile = join(dir, 'main.go')
  const viewsFile = join(dir, 'views.go')
  writeFileSync(viewsFile, views)
  writeFileSync(
    mainFile,
    `package main
import (
  "fmt"
  "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)
func main() {
  var out ssr.Buffer
  renderApp(&out)
  fmt.Print(out.String())
}`,
  )
  return execFileSync('go', ['run', mainFile, viewsFile], { encoding: 'utf8' })
}

test('a viewport widget retains its native fallback until the chunk loads', async t => {
  const initial = native(t)
  assert.match(initial, /<button type="button" data-v-[\da-f]+>1<\/button>/)
  assert.match(initial, /<div data-v-[\da-f]+><!--\[--><p role="status"/)
  assert.doesNotMatch(initial, /<textarea/)

  const boundaries = vueGoBoundaries()
  const { output } = await build({
    root: fileURLToPath(fixture),
    configFile: false,
    logLevel: 'silent',
    plugins: [
      boundaries,
      vue({
        features: { componentIdGenerator: boundaries.api.componentIdGenerator },
        template: { compilerOptions: { comments: false } },
      }),
    ],
    build: { write: false, rollupOptions: { input: fileURLToPath(new URL('entry.ts', fixture)) } },
  })
  const files = new Map(output.map(asset => ['/' + asset.fileName, asset]))
  const entry = output.find(asset => asset.type === 'chunk' && asset.isEntry)
  const editor = output.find(asset => asset.type === 'chunk' && asset.facadeModuleId?.endsWith('/Editor.vue'))
  assert.ok(entry && editor)
  assert.ok(Object.keys(entry.modules).some(module => module.endsWith('/Counter.go.vue')))
  assert.ok(output.every(asset => asset.type !== 'chunk' || !asset.facadeModuleId?.endsWith('/Counter.go.vue')))
  const release = Promise.withResolvers()
  t.after(() => release.resolve())
  let editorRequests = 0

  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (['warning', 'error'].includes(message.type())) errors.push(message.text())
  })
  await page.route('http://widgets.test/**', async route => {
    const file = files.get(new URL(route.request().url()).pathname)
    if (!file) {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><div id="app">${initial}</div><script>window.nativeCounter = document.querySelector('button')</script><script type="module" src="/${entry.fileName}"></script>`,
      })
    }

    if (file === editor) {
      editorRequests++
      await release.promise
    }
    return route.fulfill({
      contentType: file.type === 'chunk' ? 'text/javascript' : 'text/css',
      body: file.type === 'chunk' ? file.code : file.source,
    })
  })

  await page.goto('http://widgets.test/')
  await page.waitForFunction(() => document.body.dataset.counterMounted === 'true')
  await page.getByRole('button', { name: '1' }).click()
  await page.getByRole('button', { name: '2' }).waitFor()
  assert.ok(await page.evaluate(() => window.nativeCounter === document.querySelector('button')))
  assert.equal(editorRequests, 0)
  const pending = page.getByRole('status').filter({ hasText: 'Loading editor…' })
  await pending.waitFor({ state: 'visible' })

  const requested = page.waitForRequest(request => request.url().endsWith(editor.fileName))
  await pending.scrollIntoViewIfNeeded()
  await requested
  await pending.waitFor({ state: 'visible' })
  assert.equal(await page.getByLabel('Editor').count(), 0)
  release.resolve()
  await page.getByLabel('Editor').waitFor({ state: 'visible' })
  await pending.waitFor({ state: 'detached' })

  assert.equal(editorRequests, 1)
  assert.deepEqual(errors, [])
})
