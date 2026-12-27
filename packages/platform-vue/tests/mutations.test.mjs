import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import test from 'node:test'
import { chromium } from 'playwright'
import { build } from 'vite'

test('autosave, delayed confirmation and multiple writes work after hydration', async t => {
  const { output } = await build({
    root: import.meta.dirname,
    logLevel: 'silent',
    configFile: false,
    build: { write: false, rollupOptions: { input: import.meta.dirname + '/fixtures/mutations.js' } },
  })
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  const posts = []
  await page.route('http://mutation.test/**', route => {
    const request = route.request()
    if (request.method() === 'POST') {
      posts.push(request.postDataJSON())
      return route.fulfill({ json: {} })
    }
    if (request.url().endsWith('/app.js')) {
      return route.fulfill({ contentType: 'text/javascript', body: output.find(chunk => chunk.isEntry).code })
    }
    return route.fulfill({
      contentType: 'text/html',
      body: '<div id="app"><form><input><button>Save</button></form></div><button id="other">Other</button><script type="module" src="/app.js"></script>',
    })
  })

  await page.goto('http://mutation.test/')
  await page.evaluate(() => window.autosave)
  await page.getByText('Save').click()
  await page.waitForFunction(() => window.saved)
  assert.deepEqual(posts, [{ value: 7 }, { value: 11 }, { value: 99 }])
})
