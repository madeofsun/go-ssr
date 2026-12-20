import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { referenceServer } from '../apps/playground/server.mjs'
import { cases } from './cases.mjs'

let browser
before(async () => {
  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
})
after(() => browser?.close())

for (const { name, state } of cases) {
  test(`Hydrate and filter: ${name}`, async t => {
    const server = referenceServer(() => state)
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')

    const page = await browser.newPage()
    t.after(() => page.close())
    const issues = []
    page.on('pageerror', error => issues.push(error.message))
    page.on('console', msg => {
      if (['warning', 'error'].includes(msg.type())) issues.push(msg.text())
    })

    // The parser finishes before the deferred client module executes.
    await page.addInitScript(() => {
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive') {
          window.ssrNodes = [...document.querySelectorAll('#app *')]
        }
      })
    })
    const response = await page.goto(`http://127.0.0.1:${server.address().port}/`)
    assert.equal(response.status(), 200)
    assert.equal(await page.evaluate(() => window.injected), undefined)
    assert.ok(await page.evaluate(() => {
      const current = document.querySelectorAll('#app *')
      return current.length > 0 && current.length === window.ssrNodes.length &&
        window.ssrNodes.every((node, i) => node === current[i])
    }), 'Hydration must preserve the server-rendered elements')

    const titles = page.locator('li strong')
    const button = page.getByRole('button', { name: 'Unread only' })
    assert.deepEqual(await titles.allTextContents(), state.books.map(book => book.title))
    assert.equal(await button.isDisabled(), state.books.length === 0)
    if (state.books.length) {
      await button.click()
      const unread = state.books.filter(book => !book.read)
      assert.deepEqual(await titles.allTextContents(), unread.map(book => book.title))
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      await button.click()
      assert.deepEqual(await titles.allTextContents(), state.books.map(book => book.title))
    }
    assert.deepEqual(issues, [])
  })
}
