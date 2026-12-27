import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { before, after, test } from 'node:test'
import { chromium, firefox, webkit } from 'playwright'
import { checkEmbeddedAssets, checkNotices } from '../../../tests/embedded-assets.mjs'
import { renderPage } from '../dist/server/entry-server.js'

const processes = []
let databaseDir
let origin
let browser

const start = async (binary, args = []) => {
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
  databaseDir = mkdtempSync(join(tmpdir(), 'portfolio-test-'))
  const service = await start('portfolio-service', ['-db', join(databaseDir, 'portfolio.db')])
  origin = await start('dashboard', ['-service', service])
  const engine = [chromium, firefox, webkit].find(b => b.name() === (process.env.DASHBOARD_BROWSER || 'chromium'))
  assert.ok(engine, 'Set DASHBOARD_BROWSER to chromium, firefox or webkit')

  const useChrome = engine === chromium && !existsSync(chromium.executablePath())
  browser = await engine.launch(useChrome ? { channel: 'chrome' } : {})
  console.log('Dashboard browser', engine.name(), browser.version())
})
after(async () => {
  for (const server of processes.reverse()) {
    if (server.exitCode !== null || server.signalCode !== null) continue
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
  }
  if (databaseDir) rmSync(databaseDir, { recursive: true, force: true })
  await browser?.close()
})

const checkHTML = async html => {
  const stores = JSON.parse(html.match(/id="pinia-state">(.+?)<\/script>/)[1])
  const queries = JSON.parse(html.match(/id="colada-state">(.+?)<\/script>/)[1])
  assert.equal(queries.length, 1)
  const [{ key, data, ageMs }] = queries
  assert.deepEqual(key, ['portfolio', data.page, data.selectedRange])
  assert.ok(Number.isInteger(ageMs) && ageMs >= 0)
  const view = stores.portfolio.model
  assert.deepEqual(Object.keys(view).sort(), ['compared', 'drawer', 'filter', 'hidden'])
  for (const name of Object.keys(view)) assert.ok(!Object.hasOwn(data, name))
  const state = { ...data, ...view }
  assert.deepEqual(Object.keys(stores.portfolio), ['model'])
  assert.deepEqual(Object.keys(stores), ['portfolio'])
  assert.doesNotMatch(html, /id="portfolio"/)

  for (const key of ['visible', 'heldCount', 'comparison', 'dialog', 'ticker', 'status']) {
    assert.equal(Object.hasOwn(state, key), false, key)
  }

  const setup = JSON.parse(html.match(/id="setup-data">(.+?)<\/script>/)?.[1] ?? '{}')
  const { html: expected, teleports, stores: reference, stateScripts } = await renderPage(state, setup)
  assert.deepEqual(JSON.parse(JSON.stringify(reference)), stores)
  for (const document of [html, stateScripts()]) {
    const entries = JSON.parse(document.match(/id="colada-state">(.+?)<\/script>/)[1])
    assert.deepEqual(
      entries.map(({ key, data }) => ({ key, data })),
      [{ key, data }],
    )
    assert.doesNotMatch(document, /pinia-initialized|_pc_query|_pc_mutation/)
    assert.equal(document.split('"positions":').length, 2)
  }

  const [actual, destination] = html
    .split('<div id="app">')[1]
    .split(/<\/div>\s*<div id="comparison-status" role="status" aria-atomic="true">/)
  const status = destination.split(/<\/div>\s*<\/body>/)[0]
  assert.deepEqual(status ? { '#comparison-status': status } : {}, teleports)

  if (actual !== expected) {
    let i = 0
    while (actual[i] === expected[i]) i++
    const context = s => s.slice(Math.max(0, i - 25), i + 100)
    assert.fail(`First HTML difference at ${i}\nGo   ${context(actual)}\nVue  ${context(expected)}`)
  }

  return state
}

// Keep failures outside the product. The real Go dashboard handles both
// the initial HTML request and all subsequent browser queries.
const controlledDashboard = async (t, intercept) => {
  const { state, trends } = JSON.parse(readFileSync('samples/portfolio-service/dist/data.json', 'utf8'))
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
    if (/hydrat|mismatch|unhandled|AbortError/i.test(m.text())) errors.push(m.text())
  })
  const button = name => page.getByRole('button', { name, exact: true })

  return { url, page, requests, errors, button }
}

test('dashboard SSR keeps browser interactions and dialog content out of the server bundle', () => {
  const server = readFileSync(new URL('../dist/server/entry-server.js', import.meta.url), 'utf8')
  assert.doesNotMatch(
    server,
    /DashboardDialog|createPortfolioEdits|applySnapshot\$|pruneComparisons\$|useNavigation|usePortfolio\(|Simulated trades last|Download holdings|Search by name or symbol/,
  )
})

test('embedded dashboard assets use the right encoding and cache policy', async () => {
  await checkEmbeddedAssets(origin + '/')
  await checkNotices(origin, 'dashboard')
})

for (const path of [
  '/',
  '/?range=1M&filter=Crypto',
  '/?range=ALL&hidden=1',
  '/holdings',
  '/holdings?compare=AAPL,NVDA,BTC',
  '/?filter=Crypto&compare=ETH,AAPL&hidden=1',
  '/transactions',
  '/watchlist?filter=ETFs',
  '/watchlist?compare=META',
]) {
  test('native dashboard matches Vue and Vuetify on ' + path, async () => {
    const res = await fetch(origin + path)
    assert.equal(res.status, 200)
    const state = await checkHTML(await res.text())
    const url = new URL(path, origin)

    const pages = {
      '/': 'Overview',
      '/holdings': 'Holdings',
      '/watchlist': 'Watchlist',
      '/transactions': 'Transactions',
    }

    assert.equal(state.page, pages[url.pathname])
    assert.equal(state.filter, url.searchParams.get('filter') ?? 'All')
    assert.deepEqual(state.compared, url.searchParams.get('compare')?.split(',') ?? [])
    assert.equal(state.selectedRange, url.searchParams.get('range') ?? '6M')
    if (state.page === 'Overview') {
      assert.equal(state.trend.range, state.selectedRange)
    } else {
      assert.equal(state.trend, null)
    }

    assert.equal(state.hidden, url.searchParams.has('hidden'))
  })
}

test('standalone client and native responses before JS', async t => {
  const page = await browser.newPage({ javaScriptEnabled: false })
  t.after(() => page.close())
  await page.goto(origin + '/client')
  assert.equal(await page.locator('#app *').count(), 0)

  await page.goto(origin)
  assert.equal(await page.locator('tbody tr').count(), 8)
  assert.ok(await page.locator('.plot svg').isVisible())
  assert.equal(await page.locator('.balance-main h2').innerText(), '$125,733.36')

  await page.goto(origin + '/holdings?compare=AAPL,NVDA')
  assert.equal(await page.locator('.projections article').count(), 2)
  assert.match(await page.locator('.weekly-context').innerText(), /Portfolio last week/)
  assert.match(await page.locator('#comparison-status').textContent(), /Comparing 2 of 3/)
  assert.equal(await page.locator('.compare-toggle[aria-pressed=true]').count(), 2)
  assert.match(await page.locator('.projections').innerText(), /\+\$1313\.09/)

  for (const invalid of ['', 'AAPL,AAPL', 'AAPL,NVDA,BTC,ETH', 'AAPL&compare=BTC', 'UNKNOWN']) {
    assert.equal((await fetch(origin + '/?compare=' + invalid)).status, 400, invalid)
  }

  assert.equal((await fetch(origin + '/?range=nope')).status, 400)
  assert.equal((await fetch(origin + '/?filter=nope')).status, 400)
  assert.equal((await fetch(origin + '/missing')).status, 404)
})

test('page history restores the selected view and refreshes once per navigation', async t => {
  const { page, button, requests, errors, settled } = await openPortfolio(t, '/?range=1M&filter=Stocks&hidden=1')
  const rail = await page.locator('.rail').elementHandle()
  await button('Watchlist').click()
  await settled('Watchlist')

  assert.equal(page.url(), origin + '/watchlist?range=1M&hidden=1')
  assert.deepEqual(requests, ['/api/portfolio/summary?page=Watchlist'])

  await page.goBack()
  await settled('Overview')

  assert.equal(await button('1M').getAttribute('aria-pressed'), 'true')
  assert.equal(await button('Overview').getAttribute('aria-current'), 'page')
  assert.ok(await button('Stocks').isVisible())
  assert.ok(await button('Show balances').isVisible())
  assert.deepEqual(requests.slice(1).sort(), ['/api/portfolio/summary?page=Overview', '/api/portfolio/trend?range=1M'])

  await page.goForward()
  await settled('Watchlist')

  assert.deepEqual(requests.slice(3), ['/api/portfolio/summary?page=Watchlist'])
  assert.ok(await rail.evaluate(node => node === document.querySelector('.rail')))
  assert.deepEqual(errors, [])
})

test('inconsistent middleware data stops SSR before a store is serialized', async t => {
  const { url, requests } = await controlledDashboard(t, (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ page: 'Watchlist', positions: [{}], assets: [{}] }))
    return true
  })
  const response = await fetch(url + '/holdings')

  assert.equal(response.status, 502)
  assert.doesNotMatch(await response.text(), /pinia-state|Watchlist|<script/)
  assert.deepEqual(requests, ['/api/portfolio/summary?page=Holdings'])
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
  await page.addInitScript(() =>
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') window.fallback = document.querySelector('.chart-missing')
    }),
  )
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
  assert.doesNotMatch(await page.locator('.balance-main h2').innerText(), /\$/)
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
  const root = page.locator('#app > :first-child')

  assert.equal(await root.getAttribute('data-refresh'), 'loading')
  assert.ok(await page.locator('.chart-missing').isHidden())
  summary.writeHead(503).end()
  await button('Retry').waitFor()

  assert.equal(await root.getAttribute('data-refresh'), 'failed')
  assert.ok(await button('Retry chart').isHidden())
  await button('Retry').click()
  await page.locator('.plot svg').waitFor()

  assert.equal(await root.getAttribute('data-refresh'), null)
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

  assert.equal(await page.locator('#app > :first-child').getAttribute('data-refresh'), 'chart')
  assert.equal(await page.locator('.data-status').textContent(), 'Refreshing chart…')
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

// Capture the actual nodes before Vue starts. Matching innerHTML alone would
// also pass if Vue discarded the native tree and mounted a replacement.
const isolatedDashboard = async () => {
  const dir = mkdtempSync(join(databaseDir, 'watchlist-'))
  const service = await start('portfolio-service', ['-db', join(dir, 'portfolio.db')])
  return start('dashboard', ['-service', service])
}

const openPortfolio = async (t, path, options = {}, site = origin) => {
  const page = await browser.newPage(options)
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const errors = []
  const requests = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.text())
  })
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/api/')) requests.push(url.pathname + url.search)
  })
  await page.addInitScript(() =>
    document.addEventListener('readystatechange', () => {
      if (document.readyState !== 'interactive') return
      window.initialNodes = [...document.querySelectorAll('#app *, #comparison-status *')]
      const root = document.querySelector('#app > :first-child')
      if (root) window.initialRootChildren = [...root.childNodes]
    }),
  )
  const response = await page.goto(site + path)
  assert.equal(response.status(), 200)

  await page.locator('.dashboard').waitFor()

  if (path !== '/client') {
    await checkHTML(await response.text())
    assert.ok(
      await page.evaluate(() => {
        const current = document.querySelectorAll('#app *, #comparison-status *')
        return (
          current.length > 0 &&
          current.length === window.initialNodes.length &&
          window.initialNodes.every((node, i) => node === current[i])
        )
      }),
      'hydration must keep every server-rendered element',
    )
    assert.ok(
      await page.evaluate(() => {
        const current = document.querySelector('#app > :first-child').childNodes
        return (
          current.length === window.initialRootChildren.length &&
          window.initialRootChildren.every((node, i) => node === current[i])
        )
      }),
      'hydration must keep the original root children, including conditional comments',
    )
    assert.deepEqual(requests, [])
  } else {
    assert.deepEqual([...requests].sort(), ['/api/portfolio/summary?page=Overview', '/api/portfolio/trend?range=6M'])
  }

  const button = name => page.getByRole('button', { name, exact: true })
  const settled = async title => {
    await page.getByRole('heading', { level: 1, name: title, exact: true }).waitFor()
    await page.locator('.data-status').waitFor({ state: 'detached' })
  }
  return { page, button, errors, requests, settled }
}

for (const path of ['/client', '/']) {
  test('dashboard interactions ' + path, async t => {
    const site = await isolatedDashboard()
    const { page, button, requests, errors, settled } = await openPortfolio(
      t,
      path,
      {
        viewport: { width: 1366, height: 900 },
      },
      site,
    )
    const close = () => button('Close').click()
    const changed = page.waitForResponse(site + '/api/portfolio/trend?range=1M')
    await button('1M').click()
    assert.equal((await changed).status(), 200)

    await page.locator('.data-status').waitFor({ state: 'detached' })
    assert.match(await page.locator('.returns').innerText(), /past month/)
    await button('Hide balances').click()
    assert.doesNotMatch(await page.locator('.balance-main h2').innerText(), /\$/)

    await button('Show balances').click()
    await button('Allocation details').click()
    await page.getByText('Stocks ·', { exact: false }).waitFor()
    await close()
    await button('Filter').click()
    await page.locator('.popup').getByText('Crypto').click()
    // Vue removes the outgoing keyed rows at the end of the leave phase.
    await page.locator('tbody tr').nth(2).waitFor({ state: 'detached' })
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
    await button('Add to watchlist').waitFor()
    await close()
    await button('Watchlist').click()
    await settled('Watchlist')

    assert.equal(requests.at(-1), '/api/portfolio/summary?page=Watchlist')
    assert.doesNotMatch(await page.locator('tbody').innerText(), /NVDA/)
    await button('Add transaction').click()
    await page.getByLabel('Quantity').fill('10000000')
    await button('Save transaction').click()
    await page.getByRole('alert').waitFor()
    await page.getByLabel('Quantity').fill('1')
    await button('Save transaction').click()
    await settled('Transactions')
    assert.equal(await page.locator('tbody tr').count(), 4)

    await page.setViewportSize({ width: 390, height: 844 })
    await button('Open navigation').click()
    await button('Overview').click()
    await page.locator('.plot').waitFor()

    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
  })
}

const manifest = JSON.parse(readFileSync(new URL('../dist/client/.vite/manifest.json', import.meta.url), 'utf8'))
const dialog = manifest['src/components/DashboardDialog.vue']
const dialogAssets = new Set([dialog.file, ...dialog.css].map(path => '/' + path))
const dialogChunk = '**/' + dialog.file

test('keyboard search loads the dialog once and preserves the loading fallback', async t => {
  const { page, errors } = await openPortfolio(t, '/')
  const document = await page.request.get(origin + '/')
  const html = await document.text()
  assert.doesNotMatch(html, /Loading dialog|Could not load the dialog/)
  for (const asset of dialogAssets) assert.ok(!html.includes(asset))
  const initiallyLoaded = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name))
  assert.ok(initiallyLoaded.every(url => !dialogAssets.has(new URL(url).pathname)))

  const release = Promise.withResolvers()
  t.after(() => release.resolve())
  let requests = 0
  await page.route(dialogChunk, async route => {
    requests++
    await release.promise
    await route.continue()
  })

  const pending = page.getByText('Loading dialog…')
  await page.keyboard.press('Control+k')
  await pending.waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await pending.waitFor({ state: 'detached' })

  await page.keyboard.press('Control+k')
  await pending.waitFor({ state: 'visible' })
  release.resolve()
  const search = page.getByRole('textbox', { name: 'Asset search' })
  await search.waitFor({ state: 'visible' })
  await pending.waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await search.waitFor({ state: 'detached' })

  await page.keyboard.press('Control+k')
  await search.waitFor({ state: 'visible' })
  assert.equal(requests, 1)
  assert.deepEqual(errors, [])
})

test('a failed dialog chunk shows a dismissible error without breaking the dashboard', async t => {
  const { page, button, errors, settled } = await openPortfolio(t, '/')
  await page.route(dialogChunk, route => route.fulfill({ status: 404 }))

  await page.keyboard.press('Control+k')
  const failure = page.getByRole('alert').filter({ hasText: 'Could not load the dialog.' })
  await failure.waitFor({ state: 'visible' })
  assert.equal(await page.getByRole('dialog').count(), 0)

  await failure.getByRole('button', { name: 'Dismiss' }).click()
  await failure.waitFor({ state: 'detached' })
  await button('Holdings').click()
  await settled('Holdings')
  assert.deepEqual(
    errors.filter(error => !/404/.test(error)),
    [],
  )
})

test('the plain Vue dialog shares the selected ticker and resets its own form on remount', async t => {
  const { page, button, errors, settled } = await openPortfolio(t, '/')
  const asset = page.getByRole('combobox', { name: 'Asset', exact: true })
  const quantity = page.getByLabel('Quantity')
  await button('Add transaction').click()
  await asset.selectOption('NVDA')
  await quantity.fill('2')
  await button('Save transaction').click()
  await settled('Transactions')
  const row = page.locator('tbody tr').first()

  assert.equal(await row.locator('.asset b').innerText(), 'NVDA')
  assert.match(await row.innerText(), /Buy\s+2\s+\$157\.99\s+\$315\.98/)

  await button('Add transaction').click()
  assert.equal(await asset.inputValue(), 'NVDA')
  assert.equal(await quantity.inputValue(), '')

  await button('Close').click()
  assert.deepEqual(errors, [])
})

test('refreshes apply simulated trades once to the latest watchlist and quotes', async t => {
  const site = await isolatedDashboard()
  const { page, button, errors, settled } = await openPortfolio(t, '/', {}, site)
  const nvidia = page.locator('tbody tr').filter({ hasText: 'NVDA' })
  await nvidia.locator('.asset').click()
  await button('Remove from watchlist').click()
  await button('Add to watchlist').waitFor()
  await page.locator('.popup').getByText('Add transaction').click()
  await page.getByLabel('Quantity').fill('2')
  await button('Save transaction').click()
  await settled('Transactions')

  await page.route('**/api/portfolio/summary?*', async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.positions.find(p => p.symbol === 'NVDA').price = 160
    await route.fulfill({ response, json })
  })
  await button('Watchlist').click()
  await settled('Watchlist')
  assert.equal(await nvidia.count(), 0)

  await button('Holdings').click()
  await settled('Holdings')
  await nvidia.locator('.asset').click()
  const details = page.locator('.popup')
  await details.getByText('122', { exact: true }).waitFor()
  await details.getByText('$19,520.00', { exact: true }).waitFor()
  await button('Add to watchlist').click()
  await button('Remove from watchlist').waitFor()
  await details.getByText('Add transaction').click()
  await details.getByText('Available cash · $9,029.77').waitFor()
  await button('Close').click()
  await button('Transactions').click()
  await settled('Transactions')

  assert.equal(await page.locator('tbody tr').count(), 4)
  assert.match(await nvidia.first().innerText(), /Buy\s+2\s+\$157\.99\s+\$315\.98/)
  assert.deepEqual(errors, [])
})

test('a watchlist action saves once after failure and preserves a simulated trade', async t => {
  const site = await isolatedDashboard()
  const { page, button, errors, requests, settled } = await openPortfolio(t, '/', {}, site)
  const endpoint = site + '/api/portfolio/watchlist'
  await page.context().addCookies([{ name: 'fixture', value: 'private', url: site }])
  const writes = []
  let release
  const held = new Promise(resolve => {
    release = resolve
  })
  t.after(() => release())
  await page.route(endpoint, async route => {
    const request = route.request()
    writes.push(request.postDataJSON())
    assert.equal(request.method(), 'POST')
    assert.equal((await request.allHeaders()).cookie, undefined)
    if (writes.length === 1) {
      await held
      return route.fulfill({ status: 503 })
    }
    await route.continue()
  })

  await button('Add transaction').click()
  await page.getByLabel('Quantity').fill('1')
  await button('Save transaction').click()
  await settled('Transactions')
  const trade = page.locator('tbody tr').first()
  const localTrade = await trade.innerText()
  await trade.locator('.asset').click()
  const remove = button('Remove from watchlist')
  await remove.dispatchEvent('click')
  assert.deepEqual(writes, [])

  await remove.click()
  const pending = button('Saving watchlist…')
  await pending.waitFor()
  assert.ok(await pending.isDisabled())
  release()
  await page.getByRole('alert').getByText('Could not save the watchlist. Try again.').waitFor()
  assert.equal(await trade.innerText(), localTrade)

  const refreshed = page.waitForResponse(site + '/api/portfolio/summary?page=Transactions')
  await remove.click()
  assert.equal((await refreshed).status(), 200)
  await button('Add to watchlist').waitFor()
  assert.equal(await trade.innerText(), localTrade)
  assert.equal(await page.getByRole('alert').count(), 0)

  const symbol = await trade.locator('.asset b').innerText()
  assert.deepEqual(writes, [
    { symbol, watched: false },
    { symbol, watched: false },
  ])
  const next = await fetch(site + '/api/portfolio/summary?page=Watchlist')
  const state = await next.json()
  assert.equal(state.positions.find(item => item.symbol === symbol).watched, false)
  assert.equal(state.assets.find(item => item.symbol === symbol).watched, false)
  assert.equal(requests.filter(path => path === '/api/portfolio/watchlist').length, 2)
  assert.deepEqual(
    errors.filter(error => !error.includes('status of 503')),
    [],
  )
})

test('allocation and notifications navigate to filtered and complete holdings respectively', async t => {
  const { page, button, errors, settled } = await openPortfolio(t, '/')
  await page.locator('.legend button').filter({ hasText: 'Cash' }).click()
  await page.locator('.popup').getByText('Asset allocation').waitFor()
  await button('Close').click()
  await page.locator('.legend button').filter({ hasText: 'Crypto' }).click()
  await settled('Holdings')

  assert.equal(new URL(page.url()).pathname, '/holdings')
  assert.equal(new URL(page.url()).searchParams.get('filter'), 'Crypto')
  await button('Notifications').click()
  const file = page.waitForEvent('download')
  await button('Download holdings').click()
  const csv = readFileSync(await (await file).path(), 'utf8')

  assert.match(csv, /Apple/)
  assert.match(csv, /Bitcoin/)
  await settled('Holdings')

  assert.equal(new URL(page.url()).search, '')
  assert.equal(await page.locator('.bell b').count(), 0)
  assert.deepEqual(errors, [])
})

test('navigation displays new service data, cancels stale loads and recovers after failure', async t => {
  const page = await browser.newPage()
  t.after(() => page.close())
  page.setDefaultTimeout(5000)
  const button = name => page.getByRole('button', { name, exact: true })
  let attempts = 0
  let release
  const held = new Promise(resolve => {
    release = resolve
  })
  t.after(() => release())
  await page.route('**/api/portfolio/summary?*', async route => {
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
  const canceled = page.waitForEvent('requestfailed', { predicate: r => r === request })
  await button('Watchlist').click()
  await canceled
  release()
  await button('Retry').click()
  await page.locator('tbody').getByText('New price from Watchlist').waitFor()

  assert.equal(await page.locator('h1').innerText(), 'Watchlist')
  assert.equal(attempts, 2)
  assert.equal(await page.locator('.data-status').count(), 0)
})

for (const path of ['/?compare=AAPL,NVDA', '/client']) {
  test('compare, reprice and filter without a data reload on ' + path, async t => {
    const { page, button, requests, errors } = await openPortfolio(t, path)
    const startup = requests.length
    if (path === '/client') {
      await button('Compare AAPL').click()
      await button('Compare NVDA').click()
    }

    const slider = page.getByRole('slider', { name: /Price change/ })
    const apple = page.getByRole('article', { name: 'AAPL' })

    assert.equal(await slider.inputValue(), '5')
    assert.match(await apple.innerText(), /\$205\.17 → \$215\.43/)
    assert.equal(await button('Compare AAPL').getAttribute('aria-pressed'), 'true')

    await button('Compare BTC').press('Space')
    assert.ok(await button('Compare ETH').isDisabled())
    assert.ok(await page.getByRole('dialog').isHidden())

    await slider.press('Home')
    assert.equal(await slider.inputValue(), '-20')
    assert.match(await page.locator('#comparison-status').textContent(), /Comparing 3 of 3 assets at -20%/)
    assert.match(await apple.innerText(), /\$205\.17 → \$164\.14/)
    assert.match(await apple.innerText(), /−\$5252\.35/)
    assert.equal(await page.locator('.balance-main h2').innerText(), '$125,733.36')

    await button('Hide balances').click()
    assert.match(await apple.innerText(), /Position change · •••/)
    assert.doesNotMatch(await apple.innerText(), /5252/)

    await button('Filter').click()
    await page.locator('.popup').getByText('Crypto').click()
    await button('Compare AAPL').waitFor({ state: 'detached' })
    assert.equal(await page.locator('.projections article').count(), 3)

    await button('Remove NVDA').click()
    await button('Compare ETH').click()
    assert.equal(await slider.inputValue(), '-20')

    if (path !== '/client') {
      assert.equal(new URL(page.url()).searchParams.get('compare'), 'AAPL,BTC,ETH')
      await page.goBack()
      await button('Remove ETH').waitFor({ state: 'detached' })
      assert.ok(await button('Compare ETH').isEnabled())

      await page.goForward()
      await button('Remove ETH').waitFor()
      assert.equal(await slider.inputValue(), '-20')
    } else {
      assert.equal(page.url(), origin + '/client')
    }

    await button('Clear all').click()
    assert.ok(await slider.isHidden())
    assert.equal(await page.locator('#comparison-status span').count(), 0)
    assert.ok(await button('Compare BTC').isEnabled())
    assert.equal(new URL(page.url()).searchParams.has('compare'), false)
    assert.equal(requests.length, startup)
    assert.deepEqual(errors, [])
  })
}

test('comparison reuses current positions after a sale, navigation and reload', async t => {
  const { page, button, errors, settled } = await openPortfolio(t, '/holdings?compare=AAPL')
  await page.locator('.asset').filter({ hasText: 'Apple Inc.' }).click()
  await page.locator('.popup').getByText('Add transaction').click()
  await page.getByLabel('Transaction type').selectOption('Sell')

  for (const [qty, message] of [
    ['129', /more than you hold/],
    ['0.0000001', /6 decimal places/],
  ]) {
    await page.getByLabel('Quantity').fill(qty)
    await button('Save transaction').click()
    assert.match(await page.getByRole('alert').innerText(), message)
  }

  await page.getByLabel('Quantity').fill('128')
  await button('Save transaction').click()
  await settled('Transactions')
  assert.match(await page.locator('tbody tr').first().innerText(), /Sell\s+128\s+\$205\.17\s+\$26,261\.76/)

  await button('Holdings').click()
  await settled('Holdings')

  assert.ok(await button('Compare AAPL').isHidden())
  assert.match(await page.locator('.projections').innerText(), /No position/)
  await button('Watchlist').click()
  await settled('Watchlist')
  assert.equal(await button('Compare AAPL').getAttribute('aria-pressed'), 'true')

  await page.reload()
  assert.match(await page.locator('.projections').innerText(), /\+\$1313\.09/)
  assert.deepEqual(errors, [])
})

test('touch comparison controls stay reachable from small phones to desktop', async t => {
  const { page, button, errors } = await openPortfolio(t, '/holdings?compare=AAPL,NVDA,BTC', {
    hasTouch: true,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  })

  for (const width of [320, 375, 381, 390, 430, 511, 600, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    assert.deepEqual(
      await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('.v-table__wrapper, .projections, .scenario-head')]
          .filter(el => el.scrollWidth > el.clientWidth)
          .map(el => el.className),
      ),
      [],
      'overflow at ' + width,
    )
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await button('Remove BTC').tap()
  await button('Compare ETH').tap()
  await button('Remove ETH').waitFor()

  assert.equal(await button('Compare ETH').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(errors, [])
})

test('all route, range, filter and masking combinations isolate concurrent SSR snapshots', async () => {
  const routes = {
    '/': 'Overview',
    '/watchlist': 'Watchlist',
    '/holdings': 'Holdings',
    '/transactions': 'Transactions',
  }
  const filters = ['All', 'ETFs', 'Stocks', 'Crypto']
  const ranges = ['1W', '1M', '3M', '6M', '1Y', 'ALL']
  const selections = [[], ['AAPL'], ['BTC', 'ETH'], ['META', 'NVDA', 'VOO']]
  let comparisons = 0

  for (const [i, range] of ranges.entries()) {
    for (const [j, filter] of filters.entries()) {
      // Interleave private and visible pages and vary the selection between requests.
      const views = Object.entries(routes).flatMap(([route, page], k) =>
        [false, true].map(hidden => ({
          route,
          page,
          hidden,
          compared: selections[(i + j + k + Number(hidden)) % selections.length],
        })),
      )
      await Promise.all(
        views.map(async ({ route, page, hidden, compared }) => {
          const query = new URLSearchParams({ range, filter })
          if (hidden) query.set('hidden', '1')
          if (compared.length) query.set('compare', compared.join(','))
          const response = await fetch(origin + route + '?' + query)

          assert.equal(response.status, 200)
          assert.equal(response.headers.get('cache-control'), 'no-store')
          const state = await checkHTML(await response.text())

          assert.deepEqual(
            [state.page, state.selectedRange, state.filter, state.hidden, state.compared],
            [page, range, filter, hidden, compared],
          )
          assert.equal(state.trend?.range, page === 'Overview' ? range : undefined)

          comparisons++
        }),
      )
    }
  }

  assert.equal(comparisons, 192)
})

test('balance masking covers the chart, trade form, comparison and account controls', async t => {
  const { page, button, errors, requests } = await openPortfolio(t, '/?compare=AAPL')
  const plot = page.locator('.plot')
  await plot.hover()
  assert.match(await plot.getAttribute('data-value'), /^\$/)

  await button('Hide balances').click()
  await plot.hover()
  assert.equal(await plot.getAttribute('data-value'), null)

  await button('Add transaction').click()
  const popup = page.locator('.popup')
  assert.doesNotMatch(await popup.innerText(), /9,345\.75/)

  await page.getByLabel('Transaction type').selectOption('Sell')
  assert.doesNotMatch(await popup.innerText(), /128/)
  await button('Close').click()
  await page.locator('.profile').click()
  await popup.getByText('Show balances').click()

  assert.match(await page.locator('.projections').innerText(), /\+\$1313\.09/)
  assert.equal(await page.locator('.balance-main h2').innerText(), '$125,733.36')
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
})

test('an empty watchlist filter can be populated from keyboard search and exported', async t => {
  const site = await isolatedDashboard()
  const { page, button, errors, requests } = await openPortfolio(t, '/watchlist?filter=ETFs', {}, site)
  await page.locator('.empty').waitFor()
  await page.keyboard.press('Control+k')
  const query = page.getByLabel('Asset search')
  await query.fill('nonsense')
  await page.getByText('No matching assets.').waitFor()
  await query.fill('  s&p 500  ')
  await page.locator('button.choice').click()
  await button('Add to watchlist').click()
  await button('Remove from watchlist').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.popup').waitFor({ state: 'detached' })
  assert.equal(await page.locator('tbody .asset b').innerText(), 'VOO')

  await button('Compare VOO').click()
  const download = page.waitForEvent('download')
  await button('Export').click()
  const csv = readFileSync(await (await download).path(), 'utf8')

  assert.equal(csv.split('\r\n').length, 2)
  assert.match(csv, /"VOO","Vanguard S&P 500"/)
  assert.deepEqual(requests, ['/api/portfolio/watchlist', '/api/portfolio/summary?page=Watchlist'])
  assert.deepEqual(errors, [])
})

test('a late summary drops retired comparisons and stale trade symbols stay safe', async t => {
  const { page, button, errors, settled } = await openPortfolio(t, '/?compare=BTC,NVDA')
  await page.route('**/api/portfolio/summary?*', async route => {
    const response = await route.fetch()
    const json = await response.json()
    json.positions = json.positions.filter(row => row.symbol !== 'BTC')
    json.assets = json.assets.filter(row => row.symbol !== 'BTC')
    await route.fulfill({ response, json })
  })
  await button('Transactions').click()
  await settled('Transactions')
  assert.equal(new URL(page.url()).searchParams.get('compare'), 'NVDA')

  await page.locator('tbody .asset').filter({ hasText: 'BTC' }).click()
  await page.getByText('This asset is no longer available.').waitFor()
  await button('Close').click()
  await button('Add transaction').click()

  assert.ok(await page.getByLabel('Quantity').isVisible())
  assert.deepEqual(errors, [])
})

test('markup-like service text stays literal in JSON, scoped cells and the hydrated dialog', async t => {
  const { state } = JSON.parse(readFileSync('samples/portfolio-service/dist/data.json', 'utf8'))
  const name = 'R&D </script><b id="unexpected">東京 🪴</b>'
  state.positions[0].name = state.assets[0].name = name
  const { url, page, errors, requests } = await controlledDashboard(t, (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ ...state, page: 'Holdings' }))
    return true
  })
  const response = await page.goto(url + '/holdings?compare=AAPL')
  const snapshot = await checkHTML(await response.text())

  assert.equal(snapshot.assets[0].name, name)
  assert.equal(await page.locator('.asset small').first().textContent(), name)
  await page.locator('.asset').first().click()

  assert.ok((await page.locator('.popup').innerText()).includes(name))
  assert.equal(await page.locator('#unexpected').count(), 0)
  assert.deepEqual(requests, ['/api/portfolio/summary?page=Holdings', '/api/portfolio/trend?range=1W'])
  assert.deepEqual(errors, [])
})

test('client-only startup can recover from a required service failure', async t => {
  let failing = true
  const { url, page, button, errors } = await controlledDashboard(t, (req, res) => {
    if (failing && req.url.startsWith('/api/portfolio/summary?')) {
      res.writeHead(503).end('private error')
      return true
    }
  })
  await page.goto(url + '/client')

  assert.match(await page.getByRole('alert').innerText(), /Could not load portfolio/)
  assert.doesNotMatch(await page.locator('body').innerText(), /private error/)
  failing = false
  await button('Retry').click()
  await page.locator('.plot svg').waitFor()
  await button('Compare AAPL').click()

  assert.match(await page.locator('.projections').innerText(), /\+\$1313\.09/)
  assert.deepEqual(errors, [])
})

test('async setup hydrates the public result once and remounts with fresh data', async t => {
  const { trends } = JSON.parse(readFileSync('samples/portfolio-service/dist/data.json', 'utf8'))
  let percent = '2.42% </script><b id="injected">bad</b>'
  const { url, page, errors, requests, button } = await controlledDashboard(t, (req, res) => {
    if (!req.url.endsWith('trend?range=1W')) return
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ ...trends['1W'], percent, privateField: 'do-not-serialize' }))
    return true
  })
  const response = await page.goto(url + '/holdings?compare=AAPL')
  const html = await response.text()
  await checkHTML(html)
  assert.doesNotMatch(html, /do-not-serialize/)

  const data = await page.locator('#setup-data').textContent()
  assert.deepEqual(Object.values(JSON.parse(data)), [percent])
  assert.equal(await page.locator('#injected').count(), 0)
  assert.ok((await page.locator('.weekly-context').innerText()).includes(percent))
  assert.deepEqual(requests, ['/api/portfolio/summary?page=Holdings', '/api/portfolio/trend?range=1W'])

  await button('Clear all').click()
  percent = '3.10%'
  await button('Compare AAPL').click()
  await page.locator('.weekly-context').filter({ hasText: percent }).waitFor()

  assert.equal(requests.length, 3)
  assert.deepEqual(errors, [])
})

for (const failure of ['503', 'deadline']) {
  test('weekly error boundary hydrates and remounts after ' + failure, { timeout: 10000 }, async t => {
    let failing = true
    const { url, page, errors, requests, button } = await controlledDashboard(t, (req, res) => {
      if (!failing || !req.url.endsWith('trend?range=1W')) return
      if (failure === '503') res.writeHead(503).end('private upstream error')
      return true
    })
    await page.addInitScript(() =>
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive') window.initialWeek = document.querySelector('.weekly-context strong')
      }),
    )
    const response = await page.goto(url + '/holdings?compare=AAPL')
    assert.equal(response.status(), 200)

    const html = await response.text()
    await checkHTML(html)
    assert.doesNotMatch(html, /private upstream error/)

    const data = JSON.parse(await page.locator('#setup-data').textContent())
    const expected =
      failure === 'deadline'
        ? { statusCode: 504, statusMessage: 'Gateway Timeout' }
        : { statusCode: 500, statusMessage: 'Internal Server Error' }
    assert.deepEqual(Object.values(data), [expected])

    await page.getByText('Weekly performance unavailable').waitFor()
    assert.ok(await page.evaluate(() => window.initialWeek === document.querySelector('.weekly-context strong')))
    assert.equal(await page.locator('.projections article').count(), 1)
    assert.match(await page.locator('#comparison-status').innerText(), /1 of 3/)
    assert.equal(requests.length, 2)

    failing = false
    await button('Retry weekly performance').click()
    await page.getByText(/Portfolio last week/).waitFor()
    assert.equal(requests.length, 3)

    await button('Clear all').click()
    await button('Compare AAPL').click()
    await page.getByText(/Portfolio last week/).waitFor()

    assert.equal(requests.length, 4)
    assert.deepEqual(errors, [])
  })
}

test('Suspense shows the pending branch and recovers a failed comparison query', { timeout: 10000 }, async t => {
  const started = Promise.withResolvers()
  const { url, page, errors, button } = await controlledDashboard(t, (req, res) => {
    if (!req.url.endsWith('trend?range=1W')) return
    started.resolve(res)
    return true
  })
  await page.goto(url + '/holdings')
  await button('Compare AAPL').click()
  const response = await started.promise
  await page.getByText('Loading weekly performance…').waitFor()
  response.writeHead(503).end('private error')
  await page.getByText('Weekly performance unavailable').waitFor()

  assert.equal(await page.locator('.projections article').count(), 1)
  assert.deepEqual(errors, [])
})

test('removing an async comparison cancels the pending service request', { timeout: 10000 }, async t => {
  const started = Promise.withResolvers()
  const stopped = Promise.withResolvers()
  const { url, page, errors, button } = await controlledDashboard(t, (req, res) => {
    if (!req.url.endsWith('trend?range=1W')) return
    started.resolve()
    res.on('close', () => stopped.resolve())
    return true
  })
  await page.goto(url + '/holdings')
  await button('Compare AAPL').click()
  await started.promise
  await button('Clear all').click()
  await stopped.promise
  await page.locator('#comparison-status span').waitFor({ state: 'detached' })

  assert.equal(await page.locator('.weekly-context').count(), 0)
  assert.deepEqual(errors, [])
})
