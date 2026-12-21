import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { before, after, test } from 'node:test'
import { chromium } from 'playwright'
import { checkEmbeddedAssets, checkNotices } from '../../../tests/embedded-assets.mjs'
import { render } from '../dist/server/entry-server.js'

const processes = []
let origin, browser
async function start(binary, args = []) {
  const server = spawn('./dist/' + binary, ['-addr', '127.0.0.1:0', ...args], {
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  processes.push(server)
  const lines = createInterface({ input: server.stdout })
  const [url] = await Promise.race([
    once(lines, 'line'),
    once(server, 'exit').then(() => {
      throw new Error(binary + ' exited before listening')
    }),
  ])
  return url
}
before(async () => {
  const service = await start('portfolio-service')
  origin = await start('dashboard', ['-service', service])
  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
})
after(async () => {
  for (const server of processes.reverse()) server.kill()
  await browser?.close()
})

test('embedded dashboard assets use the right encoding and cache policy', async () => {
  await checkEmbeddedAssets(origin + '/')
  await checkNotices(origin)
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
    assert.equal(state.selectedRange, url.searchParams.get('range') ?? '6M')
    if (state.page === 'Overview') assert.equal(state.trend.range, state.selectedRange)
    else assert.equal(state.trend, null)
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
    const requests = []
    page.on('request', (req) => {
      if (req.url().includes('/api/')) requests.push(req.url())
    })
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
    assert.deepEqual([...requests].sort(), path === '/' ? [] : [
      origin + '/api/portfolio/summary?page=Overview',
      origin + '/api/portfolio/trend?range=6M',
    ])
    const changed = page.waitForResponse(origin + '/api/portfolio/trend?range=1M')
    await button('1M').click()
    assert.equal((await changed).status(), 200)
    await page.locator('.data-status').waitFor({ state: 'detached' })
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
    await page.locator('.data-status').waitFor({ state: 'detached' })
    assert.equal(requests.at(-1), origin + '/api/portfolio/summary?page=Watchlist')
    assert.doesNotMatch(await page.locator('tbody').innerText(), /NVDA/)
    await button('Add transaction').click()
    await page.getByLabel('Quantity').fill('10000000')
    await button('Save transaction').click()
    await page.getByRole('alert').waitFor()
    await page.getByLabel('Quantity').fill('1')
    await button('Save transaction').click()
    await page.locator('.data-status').waitFor({ state: 'detached' })
    assert.equal(await page.locator('tbody tr').count(), 4)
    await page.setViewportSize({ width: 390, height: 844 })
    await button('Open navigation').click()
    await button('Overview').click()
    await page.locator('.plot').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
  })
}

test('navigation displays new service data, cancels stale loads and recovers after failure', async (t) => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  let attempts = 0
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  t.after(() => release())
  await page.route('**/api/portfolio/summary?*', async (route) => {
    const url = new URL(route.request().url())
    const response = await route.fetch()
    const json = await response.json()
    if (url.searchParams.get('page') === 'Holdings') {
      await held
    } else if (attempts++ === 0) {
      return route.fulfill({ status: 503, body: 'failure' })
    }
    json.assets[0].name = 'New price from ' + json.page
    await route.fulfill({ response, json })
  })
  await page.goto(origin)
  const slow = page.waitForRequest('**/api/portfolio/summary?page=Holdings')
  await button('Holdings').click()
  const request = await slow
  const canceled = page.waitForEvent('requestfailed', { predicate: (r) => r === request })
  await button('Watchlist').click()
  await canceled
  release()
  await button('Retry').click()
  await page.locator('tbody').getByText('New price from Watchlist').waitFor()
  assert.equal(await page.locator('h1').innerText(), 'Watchlist')
  assert.equal(attempts, 2)
  assert.equal(await page.locator('.data-status').count(), 0)
})
