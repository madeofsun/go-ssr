import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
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

async function checkHTML(html) {
  const state = JSON.parse(html.match(/id="portfolio">(.+?)<\/script>/)[1])
  const expected = await render(state)
  const actual = html.split('<div id="app">')[1].split('</div>\n</body>')[0]
  if (actual !== expected) {
    let i = 0
    while (actual[i] === expected[i]) i++
    const context = (s) => s.slice(Math.max(0, i - 25), i + 100)
    assert.fail(`First HTML difference at ${i}\nGo   ${context(actual)}\nVue  ${context(expected)}`)
  }
  return state
}

// Keep failures outside the product. The real Go dashboard handles both
// the initial HTML request and all subsequent browser queries.
async function controlledDashboard(t, intercept) {
  const { state, trends } = JSON.parse(readFileSync('apps/portfolio-service/dist/data.json', 'utf8'))
  const requests = []
  const service = createServer((req, res) => {
    requests.push(req.url)
    if (intercept(req, res)) return
    const url = new URL(req.url, 'http://localhost')
    res.setHeader('Content-Type', 'application/json')
    if (url.pathname === '/api/portfolio/summary') {
      res.end(JSON.stringify({ ...state, page: url.searchParams.get('page'), trend: undefined }))
    } else if (url.pathname === '/api/portfolio/trend') {
      res.end(JSON.stringify(trends[url.searchParams.get('range')]))
    } else {
      res.writeHead(404).end()
    }
  })
  service.listen(0, '127.0.0.1')
  await once(service, 'listening')
  t.after(() => {
    service.close()
    service.closeAllConnections()
  })
  const url = await start('dashboard', ['-service', 'http://127.0.0.1:' + service.address().port])
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (/hydrat|mismatch/i.test(m.text())) errors.push(m.text())
  })
  const button = name => page.getByRole('button', { name, exact: true })
  return { url, page, requests, errors, button }
}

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
    const state = await checkHTML(await res.text())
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

test('partial SSR hydrates without refetch and retries only the missing chart', async t => {
  let unavailable = true
  const { url, page, requests, errors, button } = await controlledDashboard(t, (req, res) => {
    if (unavailable && req.url.startsWith('/api/portfolio/trend?')) {
      res.writeHead(503).end('private upstream error')
      return true
    }
  })
  const browserRequests = []
  page.on('request', req => {
    if (req.url().includes('/api/')) browserRequests.push(req.url())
  })
  await page.addInitScript(() => document.addEventListener('readystatechange', () => {
    if (document.readyState === 'interactive') window.fallback = document.querySelector('.chart-missing')
  }))
  const response = await page.goto(url + '/?range=1Y&filter=Crypto')
  assert.equal(response.status(), 200)
  const html = await response.text()
  assert.doesNotMatch(html, /private upstream error/)
  const state = await checkHTML(html)
  assert.equal(state.trend, null)
  assert.equal(state.selectedRange, '1Y')
  assert.ok(await page.evaluate(() => window.fallback && window.fallback === document.querySelector('.chart-missing')))
  assert.deepEqual(browserRequests, [])
  assert.deepEqual([...requests].sort(), ['/api/portfolio/summary?page=Overview', '/api/portfolio/trend?range=1Y'])
  assert.equal(await button('1Y').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('tbody tr').count(), 2)
  await button('Hide balances').click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  unavailable = false
  await button('Retry chart').click()
  await page.locator('.plot svg').waitFor()
  assert.deepEqual(browserRequests, [url + '/api/portfolio/trend?range=1Y'])
  assert.equal(requests.length, 3)
  assert.match(await page.locator('.returns').innerText(), /past year/)
  assert.doesNotMatch(await page.locator('.balance-main').innerText(), /\$/)
  assert.equal(await page.locator('tbody tr').count(), 2)
  assert.deepEqual(errors, [])
})

test('returning from Holdings waits for Overview before offering a retry', { timeout: 10000 }, async t => {
  const pending = Promise.withResolvers()
  let first = true
  const { url, page, button, errors } = await controlledDashboard(t, (req, res) => {
    if (req.url === '/api/portfolio/summary?page=Overview' && first) {
      first = false
      pending.resolve(res)
      return true
    }
  })
  await page.goto(url + '/holdings')
  await button('Overview').click()
  const summary = await pending.promise
  await page.getByText('Refreshing portfolio…').waitFor()
  assert.ok(await page.locator('.chart-missing').isHidden())
  summary.writeHead(503).end()
  await button('Retry').waitFor()
  assert.ok(await button('Retry chart').isHidden())
  await button('Retry').click()
  await page.locator('.plot svg').waitFor()
  assert.deepEqual(errors, [])
})

test('changing ranges cancels a pending chart retry', { timeout: 10000 }, async t => {
  let first = true
  const started = Promise.withResolvers()
  const stopped = Promise.withResolvers()
  const { url, page, button, errors } = await controlledDashboard(t, (req, res) => {
    if (req.url !== '/api/portfolio/trend?range=6M') return
    if (first) {
      first = false
      res.writeHead(503).end()
    } else {
      res.once('close', stopped.resolve)
      started.resolve()
    }
    return true
  })
  await page.goto(url)
  await button('Retry chart').click()
  await started.promise
  await button('1Y').click()
  await stopped.promise
  await page.locator('.plot svg').waitFor()
  assert.match(await page.locator('.returns').innerText(), /past year/)
  assert.equal(await button('1Y').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.data-status').count(), 0)
  assert.deepEqual(errors, [])
})

test('browser deadlines and required failures stop the pending chart at the service', { timeout: 15000 }, async t => {
  let mode = 'ok'
  const blocked = Promise.withResolvers()
  const stopped = []
  const { url, page, button, errors } = await controlledDashboard(t, (req, res) => {
    if (mode === 'ok') return
    if (req.url.startsWith('/api/portfolio/trend?')) {
      // Do not reply. The abort must reach the upstream HTTP connection.
      stopped.push(once(res, 'close').then(() => req.url))
      if (mode === 'fail-summary') blocked.resolve()
      return true
    }
    if (mode === 'fail-summary') {
      blocked.promise.then(() => res.writeHead(503).end())
      return true
    }
  })
  await page.goto(url)
  mode = 'slow-chart'
  await button('1M').click()
  await button('Retry chart').waitFor()
  assert.equal(await button('1M').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('tbody tr').count(), 8)
  assert.equal(await page.locator('.returns').count(), 0)
  mode = 'ok'
  await button('Retry chart').click()
  await page.locator('.plot svg').waitFor()
  assert.match(await page.locator('.returns').innerText(), /past month/)
  mode = 'fail-summary'
  await button('3M').click()
  await button('Retry').waitFor()
  assert.match(await page.locator('.returns').innerText(), /past month/)
  mode = 'ok'
  await button('Retry').click()
  await page.locator('.data-status').waitFor({ state: 'detached' })
  assert.match(await page.locator('.returns').innerText(), /past 3 months/)
  assert.deepEqual(await Promise.all(stopped), ['/api/portfolio/trend?range=1M', '/api/portfolio/trend?range=3M'])
  assert.deepEqual(errors, [])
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
