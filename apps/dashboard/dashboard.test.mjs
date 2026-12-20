import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { before, after, test } from 'node:test'
import { chromium } from 'playwright'
import { render } from './dist/server/entry-server.js'

let server, origin, browser
before(async () => {
  server = spawn('./dist/dashboard', ['-addr', '127.0.0.1:0'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const lines = createInterface({ input: server.stdout })
  ;[origin] = await Promise.race([
    once(lines, 'line'),
    once(server, 'exit').then(() => {
      throw new Error('Go dashboard exited before listening')
    }),
  ])
  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
})
after(async () => {
  server?.kill()
  await browser?.close()
})

for (const path of [
  '/',
  '/?range=1M&filter=Crypto',
  '/?range=ALL&hidden=1',
  '/holdings',
  '/transactions',
  '/watchlist?filter=ETFs',
]) {
  test('native dashboard matches Vue and Vuetify on ' + path, async () => {
    const res = await fetch(origin + path)
    assert.equal(res.status, 200)
    const html = await res.text()
    const state = JSON.parse(html.match(/id="portfolio">(.+?)<\/script>/)[1])
    const expected = await render(state)
    const actual = html.split('<div id="app">')[1].split('</div>\n</body>')[0]
    if (actual !== expected) {
      let i = 0
      while (actual[i] === expected[i]) i++
      const context = (s) => s.slice(Math.max(0, i - 25), i + 100)
      assert.fail(`First HTML difference at ${i}\nGo   ${context(actual)}\nVue  ${context(expected)}`)
    }
    const url = new URL(path, origin)
    assert.equal(
      state.page,
      {
        '/': 'Overview',
        '/holdings': 'Holdings',
        '/watchlist': 'Watchlist',
        '/transactions': 'Transactions',
      }[url.pathname],
    )
    assert.equal(state.filter, url.searchParams.get('filter') ?? 'All')
    assert.equal(state.trend.range, url.searchParams.get('range') ?? '6M')
    assert.equal(state.hidden, url.searchParams.has('hidden'))
  })
}

test('standalone client and native responses before JS', async (t) => {
  const page = await browser.newPage({ javaScriptEnabled: false })
  t.after(() => page.close())
  await page.goto(origin + '/client')
  assert.equal(await page.locator('#app *').count(), 0)
  await page.goto(origin)
  assert.equal(await page.locator('tbody tr').count(), 8)
  assert.ok(await page.locator('.plot svg').isVisible())
  assert.equal(await page.locator('.balance-main').innerText(), '$125,733.36')
  assert.equal((await fetch(origin + '/?range=nope')).status, 400)
  assert.equal((await fetch(origin + '/?filter=nope')).status, 400)
  assert.equal((await fetch(origin + '/missing')).status, 404)
})

for (const path of ['/client', '/']) {
  test('dashboard interactions ' + path, async (t) => {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } })
    t.after(() => page.close())
    page.setDefaultTimeout(4500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (['warning', 'error'].includes(m.type())) errors.push(m.text())
    })
    await page.addInitScript(() =>
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive') window.original = [...document.querySelectorAll('#app *')]
      }),
    )
    await page.goto(origin + path)
    await page.waitForSelector('tbody tr')
    if (path === '/')
      assert.ok(
        await page.evaluate(
          () =>
            window.original.length > 100 &&
            [...document.querySelectorAll('#app *')].every((node, i) => node === window.original[i]),
        ),
      )
    const button = (name) => page.getByRole('button', { name, exact: true })
    const close = () => button('Close').click()
    await button('1M').click()
    assert.match(await page.locator('.returns').innerText(), /past month/)
    await button('Hide balances').click()
    assert.doesNotMatch(await page.locator('.balance-main').innerText(), /\$/)
    await button('Show balances').click()
    await button('Allocation details').click()
    await page.getByText('Stocks ·', { exact: false }).waitFor()
    await close()
    await button('Filter').click()
    await page.locator('.popup').getByText('Crypto').click()
    assert.equal(await page.locator('tbody tr').count(), 2)
    if (path === '/') {
      const params = new URL(page.url()).searchParams
      assert.equal(params.get('range'), '1M')
      assert.equal(params.get('filter'), 'Crypto')
      await page.goBack()
      await page.locator('tbody tr').nth(7).waitFor()
      await page.goForward()
      await page.locator('tbody tr').nth(2).waitFor({ state: 'detached' })
      assert.equal(await page.locator('tbody tr').count(), 2)
    }
    const download = page.waitForEvent('download')
    await button('Export').click()
    const csv = readFileSync(await (await download).path(), 'utf8')
    assert.match(csv, /Bitcoin/)
    assert.doesNotMatch(csv, /Apple/)
    await button('Search assets').click()
    await page.getByLabel('Asset search').fill('NVIDIA')
    await page.locator('button.choice').first().click()
    await button('Remove from watchlist').click()
    await close()
    await button('Watchlist').click()
    assert.doesNotMatch(await page.locator('tbody').innerText(), /NVDA/)
    await button('Add transaction').click()
    await page.getByLabel('Quantity').fill('10000000')
    await button('Save transaction').click()
    await page.getByRole('alert').waitFor()
    await page.getByLabel('Quantity').fill('1')
    await button('Save transaction').click()
    assert.equal(await page.locator('tbody tr').count(), 4)
    await page.setViewportSize({ width: 390, height: 844 })
    await button('Open navigation').click()
    await button('Overview').click()
    await page.locator('.plot').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
  })
}
