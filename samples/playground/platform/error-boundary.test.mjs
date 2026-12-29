import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { chromium } from 'playwright'
import { compile, vueGoBoundaries } from '@go-ssr/compiler-vue'

for (const mode of ['manual', 'automatic', 'failed retry']) {
  test(`Go fallback hydrates and recovers in place with ${mode} recovery`, async () => {
    const root = mkdtempSync(join(import.meta.dirname, '.boundary-browser-'))
    const sources = {
      'Page.go.vue': `<script setup lang="ts">
    import ErrorBoundary from '@go-ssr/runtime/ErrorBoundary.go.vue'
    import Bad from './Bad.go.vue'
    const report = $clientOnly((error: unknown) => { window.reports.push(error) })
    </script><template><main><ErrorBoundary @error="report" ${mode === 'manual' ? '' : 'retry-on-client'}><Bad/>
      <template #error="{error, clearBoundaryError}">
        <button id="fallback" @click="clearBoundaryError">{{ error.status }} {{ error.message }}</button>
      </template>
    </ErrorBoundary><p id="sibling">sibling</p></main></template>`,
      'Bad.go.vue': `<script setup lang="ts">
    import { load } from './load.go'
    const item = await load({ id: 'value' })
    </script><template><b id="ready">{{ item.label }}</b></template>`,
      'load.go.ts': `import { defineQuery } from '@go-ssr/runtime/data'
    export type Input = { id: string }
    export type Item = { label: string }
    export const request = defineQuery<Input, Item>('/api/item')
    export async function load(input: Input): Promise<Item> { return await request(input) }`,
    }
    let browser, server
    try {
      for (const [file, source] of Object.entries(sources)) writeFileSync(join(root, file), source)
      const rendered = join(root, 'render.go')
      const runner = join(root, 'runner.go')
      writeFileSync(
        rendered,
        compile({
          packageName: 'main',
          modules: { 'load.go.ts': sources['load.go.ts'] },
          components: Object.fromEntries(
            ['Page', 'Bad'].map(name => [
              name,
              {
                filename: name + '.go.vue',
                source: sources[name + '.go.vue'],
                exported: name === 'Page',
              },
            ]),
          ),
        }),
      )
      writeFileSync(
        runner,
        `package main
  import ("context"; "encoding/json"; "fmt"; "net/http"; "net/http/httptest"; "time";
    "github.com/madeofsun/go-ssr/packages/runtime/go/ssr";
    "github.com/madeofsun/go-ssr/packages/runtime/go/data")
  func main() {
    server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
      http.Error(w, "private upstream error", 503)
    }))
    defer server.Close()
    client, err := data.NewClient(server.URL, 5*time.Second)
    if err != nil { panic(err) }
    var out ssr.Buffer
    out.SetRequest(context.Background(), client)
    RenderPage(&out)
    if err:= out.Err(); err != nil { panic(err) }
    state, err := json.Marshal(out.SetupData())
    if err != nil { panic(err) }
    fmt.Printf("<div id=app>%s</div><script type=application/json id=setup>%s</script>",out.String(),state)
  }`,
      )
      const html = execFileSync('go', ['run', runner, rendered], { encoding: 'utf8' })
      assert.doesNotMatch(html, /private upstream error/)
      writeFileSync(
        join(root, 'index.html'),
        '<!doctype html><head><link rel="icon" href="data:,"></head><body>' +
          html +
          `<script>window.reports=[]; window.fallback = document.querySelector('#fallback')
  window.sibling = document.querySelector('#sibling')</script><script type="module" src="/entry.ts"></script>`,
      )
      writeFileSync(
        join(root, 'entry.ts'),
        `import { createSSRApp } from 'vue'
    import { provideSetup } from '@go-ssr/runtime/setup'
    import Page from './Page.go.vue'
    const app = createSSRApp(Page)
    provideSetup(app, JSON.parse(document.querySelector('#setup')!.textContent!))
    app.mount('#app')
    document.body.dataset.mounted = 'true'`,
      )
      let calls = 0
      server = await createServer({
        root,
        configFile: false,
        cacheDir: join(root, 'node_modules/.vite'),
        optimizeDeps: { include: ['vue', '@pinia/colada', 'pinia'] },
        logLevel: 'silent',
        plugins: [
          vueGoBoundaries(),
          vue(),
          {
            name: 'api',
            configureServer(server) {
              server.middlewares.use('/api/item', (_, response) => {
                calls++
                response.setHeader('content-type', 'application/json')
                if (mode === 'failed retry' && calls === 1) response.statusCode = 400
                response.end(JSON.stringify({ label: 'recovered' }))
              })
            },
          },
        ],
        server: { host: '127.0.0.1', port: 0, hmr: false },
      })
      await server.listen()
      browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
      const page = await browser.newPage()
      page.setDefaultTimeout(5000)
      const errors = []
      page.on('response', response => {
        if (mode !== 'failed retry' && response.status() >= 400) errors.push(response.url())
      })
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', message => {
        if (mode === 'failed retry' && message.text().includes('400')) return
        if (['error', 'warning'].includes(message.type())) errors.push([message.location().url, message.text()])
      })
      await page.goto(server.resolvedUrls.local[0])
      try {
        await page.locator('[data-mounted=true]').waitFor({ timeout: 15000 })
      } catch (error) {
        throw new Error(JSON.stringify(errors), { cause: error })
      }
      if (mode === 'manual') {
        assert.equal(await page.locator('#fallback').textContent(), '500 Internal Server Error')
        assert.equal(await page.evaluate(() => window.fallback === document.querySelector('#fallback')), true)
        assert.equal(calls, 0)
        await page.locator('#fallback').click()
      } else if (mode === 'failed retry') {
        await page.waitForFunction(() => window.reports.length === 1)
        await page.locator('#fallback').click()
      }
      await page.locator('#ready').waitFor({ timeout: 15000 })
      assert.equal(await page.locator('#ready').textContent(), 'recovered')
      assert.equal(await page.evaluate(() => window.sibling === document.querySelector('#sibling')), true)
      assert.deepEqual(errors, [])
      assert.equal(calls, mode === 'failed retry' ? 2 : 1)
      assert.equal(await page.evaluate(() => window.reports.length), mode === 'failed retry' ? 1 : 0)
    } finally {
      await browser?.close()
      await server?.close()
      rmSync(root, { recursive: true, force: true })
    }
  })
}
