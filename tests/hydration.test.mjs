import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { render } from '../apps/playground/dist/server/entry-server.js'
import { referenceServer } from '../apps/playground/server.mjs'
import { cases } from './cases.mjs'

let browser
let nativeURL
let child
before(async () => {
  child = spawn('./dist/playground', ['-addr', '127.0.0.1:0'], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const output = createInterface({ input: child.stdout })
  const line = once(output, 'line')
  await once(child, 'spawn')
  const [url] = await Promise.race([
    line,
    once(child, 'exit').then(([code]) => { throw new Error('Go preview exited with ' + code) }),
  ])
  nativeURL = url
  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
})
after(() => child?.kill())
after(() => browser?.close())

for (const { name, state } of cases) {
  test(`Vue hydration: ${name}`, async t => {
    const server = referenceServer(() => state)
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')

    await checkHydration(t, `http://127.0.0.1:${server.address().port}/`, state)
  })

  test(`Native SSR and hydration: ${name}`, async t => {
    await checkHydration(t, `${nativeURL}/${name}`, state)
  })
}

async function checkHydration(t, url, state) {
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
  const response = await page.goto(url)
  assert.equal(response.status(), 200)
  const html = await render(state)
  assert.ok((await response.text()).includes(`<div id="app">${html}</div>`),
    'The HTTP response must contain the exact Vue SSR output')
  assert.equal(await page.evaluate(() => window.injected), undefined)
  assert.ok(await page.evaluate(() => {
    const current = document.querySelectorAll('#app *')
    return current.length > 0 && current.length === window.ssrNodes.length &&
      window.ssrNodes.every((node, i) => node === current[i])
  }), 'Hydration must preserve the server-rendered elements')

  const titles = page.locator('li strong')
  const button = page.getByRole('button', { name: 'Unread only' })
  const card = page.locator('main#reading.card.reading-list')
  const heading = card.locator('h1')
  const accent = () => card.evaluate(el => el.style.getPropertyValue('--accent').trim())
  assert.equal(await heading.textContent(), 'Reading list')
  assert.equal(await accent(), '#25644f')
  assert.equal(await card.evaluate(el => el.style.getPropertyValue('--rule').trim()), '2px')
  assert.equal(await card.evaluate(el => el.classList.contains('empty')), !state.books.length)
  assert.deepEqual(await titles.allTextContents(), state.books.map(book => book.title))
  assert.equal(await button.isDisabled(), state.books.length === 0)
  if (state.books.length) {
    await button.click()
    const unread = state.books.filter(book => !book.read)
    assert.deepEqual(await titles.allTextContents(), unread.map(book => book.title))
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await heading.textContent(), 'Unread books')
    assert.equal(await accent(), '#214989')
    assert.equal(await card.evaluate(el => el.classList.contains('filtered')), true)
    await button.click()
    assert.equal(await heading.textContent(), 'Reading list')
    assert.equal(await accent(), '#25644f')
    assert.equal(await card.evaluate(el => el.classList.contains('filtered')), false)
    assert.deepEqual(await titles.allTextContents(), state.books.map(book => book.title))
  }
  assert.deepEqual(issues, [])
}
