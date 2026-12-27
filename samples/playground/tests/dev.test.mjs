import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { devServer } from '../../../packages/platform-vue/tests/dev.mjs'

test('Go SSR, Vue HMR and recovery in a clean playground', { timeout: 90000 }, async t => {
  const { origin, get, root, temp, logs, browser, page, mounted, issues } = await devServer(t, 'playground', [
    'tests/fixtures',
  ])
  const redirect = await get('library')

  assert.equal(redirect.status, 302, await redirect.text())
  assert.equal(redirect.headers.get('location'), '/reading')
  assert.equal((await get('reading/progress?requireGoal=1')).status, 403)
  assert.equal((await get('reading/not/a/page')).status, 404)

  const html = await (await get('reading')).text()
  assert.match(html, /\/@vite\/client/)
  assert.match(html, /Log 2 minutes/)
  assert.match(html, /id="pinia-state"/)

  const ssrPage = await browser.newPage({ javaScriptEnabled: false })
  await ssrPage.goto(origin + 'reading')

  assert.equal(await ssrPage.locator('body').evaluate(el => getComputedStyle(el).margin), '0px')
  assert.equal(await ssrPage.locator('main ul').evaluate(el => getComputedStyle(el).borderTopWidth), '2px')

  await page.goto(origin + 'reading')
  await mounted()
  assert.equal(await page.locator('main ul').evaluate(el => getComputedStyle(el).borderTopWidth), '2px')

  await page.getByText('Log 2 minutes').click()

  const widget = join(root, 'src/components/PrintList.vue')
  writeFileSync(widget, readFileSync(widget, 'utf8').replace('Print list', 'Print this list'))
  await page.getByText('Print this list').waitFor({ state: 'attached' })
  assert.doesNotMatch(await (await get('reading')).text(), /Print this list/)

  const generated = join(root, '.go-ssr/go')
  assert.equal(existsSync(generated), false)
  mkdirSync(generated)
  const staleFile = join(generated, 'deleted.go')
  const staleOutput = 'package vueApp\nvar _ = deletedSymbol\n'
  writeFileSync(staleFile, staleOutput)

  const counter = join(root, 'src/components/Counter.go.vue')
  const original = readFileSync(counter, 'utf8')
  const updated = original.replace('Log 2 minutes', 'Log a sprint')
  writeFileSync(counter, updated)
  await page.getByText('Log a sprint').waitFor()

  assert.match(await (await get('reading')).text(), /Log a sprint/)
  assert.match(await page.locator('output').textContent(), /1 sprint · 2 min/)

  writeFileSync(counter, updated.replace('color: white', 'color: rgb(1, 2, 3)'))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.counter button')).color === 'rgb(1, 2, 3)')
  assert.match(await page.locator('output').textContent(), /1 sprint/)

  const list = join(root, 'src/pages/[shelf]/index.go.vue')
  writeFileSync(list, readFileSync(list, 'utf8').replace('Reading sprints</h2>', 'Time spent reading</h2>'))
  await page.getByText('Time spent reading').waitFor()

  assert.match(await (await get('reading')).text(), /Time spent reading/)
  assert.match(await page.locator('output').textContent(), /1 sprint/)

  const changeAndReload = async (path, text) => {
    const loaded = page.waitForEvent('load')
    writeFileSync(path, text)
    await loaded
    await mounted()
  }

  const store = join(root, 'src/stores/counter.go.ts')
  await changeAndReload(store, readFileSync(store, 'utf8').replace('ref(0)', 'ref(3)'))

  assert.match(await page.locator('output').textContent(), /3 sprints · 6 min/)
  assert.match(await (await get('reading')).text(), /3 sprints · 6 min/)

  writeFileSync(counter, updated.replace('<button ', '<button v-cloak '))
  await page
    .locator('vite-error-overlay')
    .getByText(/Unsupported directive v-cloak/)
    .waitFor()

  assert.equal((await get('reading')).status, 500)
  await changeAndReload(counter, original)
  await page.getByText('Log 2 minutes').waitFor()

  const main = join(root, 'platform/main.go')
  const source = readFileSync(main, 'utf8')
  writeFileSync(main, source + '\nvar _ = missingSymbol\n')
  await page
    .locator('vite-error-overlay')
    .getByText(/undefined: missingSymbol/)
    .waitFor()
  await changeAndReload(main, source.replace('"/reading"', '"/empty"'))
  assert.equal((await get('')).headers.get('location'), '/empty')

  // All shared Go roots live outside the Vite app directory.
  for (const file of [
    'packages/platform-vue/go/page.go',
    'packages/runtime/go/ssr/html.go',
    'go-forks/vue-router/router.go',
  ]) {
    const shared = join(temp, file)
    await changeAndReload(shared, readFileSync(shared, 'utf8') + '\n// Shared Go edit\n')
  }

  const data = join(temp, 'tests/fixtures/reading.json')
  await changeAndReload(data, readFileSync(data, 'utf8').replace('Beowulf', 'Another book'))
  await page.getByText('Another book').waitFor()

  const newPage = join(root, 'src/pages/[shelf]/extra.go.vue')
  await changeAndReload(
    newPage,
    `<script setup lang="ts">
    import type { ShelfProps } from '../../core/reading.go'
    definePage({ name: 'extra', props: true })
    defineProps<ShelfProps>()
  </script>
  <template><main>New reading page</main></template>`,
  )
  await page.goto(origin + 'reading/extra')
  await mounted()
  await page.getByText('New reading page').waitFor()

  assert.match(await (await get('reading/extra')).text(), /New reading page/)

  assert.match(logs.join('\n'), /^.+ \[vite\] \(server\) SSR ready$/m)
  assert.match(
    logs.join('\n'),
    /^.+ \[go-ssr\] GET \/reading total=\S+ render=\S+ housekeeping=\S+ network=0s requests=0$/m,
  )
  assert.ok(logs.every(line => !line.includes('[go-ssr:access]') && !line.includes('requireGoal=')))
  assert.deepEqual(issues, [])
  assert.equal(readFileSync(staleFile, 'utf8'), staleOutput)
})
