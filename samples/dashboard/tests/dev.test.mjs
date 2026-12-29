import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test, { before } from 'node:test'
import { devServer } from '../../../packages/platform-vue/tests/dev.mjs'
import { initial, cash, history } from '../../portfolio-service/src/fixture.mjs'
import { portfolio } from '../src/utils/portfolioView.ts'

// A dev renderer inherits the environment of the test process. Keep it
// away from any account database configured for the local preview.
before(t => {
  for (const key of ['DASHBOARD_USERS', 'DASHBOARD_WATCHLIST_DB']) {
    const value = process.env[key]
    if (value === undefined) continue
    delete process.env[key]
    t.after(() => {
      process.env[key] = value
    })
  }
})

const serviceFiles = [
  'samples/portfolio-service/embed.go',
  'samples/portfolio-service/src',
  'samples/portfolio-service/platform',
]

test('dashboard dev starts with no configured portfolio service', async t => {
  const previous = process.env.PORTFOLIO_SERVICE
  delete process.env.PORTFOLIO_SERVICE
  t.after(() => {
    if (previous !== undefined) process.env.PORTFOLIO_SERVICE = previous
  })

  const { origin, get, issues, browser } = await devServer(t, 'dashboard', serviceFiles)
  const response = await get('')
  const html = await response.text()

  assert.equal(response.status, 200, html)
  assert.match(html, /Total balance/)
  assert.equal((await get('api/portfolio/summary?page=Overview')).status, 200)

  const ssrPage = await browser.newPage({ javaScriptEnabled: false })
  await ssrPage.goto(origin)

  assert.equal(await ssrPage.locator('head link[rel="stylesheet"][href*="vuetify"]').count(), 1)
  assert.equal(await ssrPage.locator('.rail').evaluate(el => getComputedStyle(el).position), 'fixed')
  const search = ssrPage.locator('.v-btn.search')

  assert.equal(await search.evaluate(el => getComputedStyle(el).display), 'flex')
  assert.equal(await search.evaluate(el => getComputedStyle(el).getPropertyValue('--v-theme-surface')), '255,255,255')
  assert.deepEqual(issues, [])
})

test('dashboard dev SSR hydrates, traces parallel queries and updates Vue and Go', { timeout: 90000 }, async t => {
  const snapshot = portfolio(initial, cash, history)
  const calls = []
  const service = createServer((req, res) => {
    calls.push(req.url)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(req.url.startsWith('/api/portfolio/summary?') ? snapshot : snapshot.trend))
  })
  service.listen(0, '127.0.0.1')
  await once(service, 'listening')
  const previous = process.env.PORTFOLIO_SERVICE
  process.env.PORTFOLIO_SERVICE = 'http://127.0.0.1:' + service.address().port
  t.after(() => {
    service.close()
    if (previous === undefined) {
      delete process.env.PORTFOLIO_SERVICE
    } else {
      process.env.PORTFOLIO_SERVICE = previous
    }
  })

  const { origin, get, root, logs, page, mounted, issues } = await devServer(t, 'dashboard', serviceFiles)
  const response = await get('')
  const html = await response.text()

  assert.equal(response.status, 200, html)
  assert.match(html, /Total balance/)
  assert.deepEqual(calls.sort(), ['/api/portfolio/summary?page=Overview', '/api/portfolio/trend?range=6M'])

  // Inspect the app's cache through Colada's public API in the temporary Vite app.
  writeFileSync(join(root, 'cache.client.ts'), "export { useQueryCache } from '@pinia/colada'")
  calls.length = 0
  await page.goto(origin)
  await mounted()
  await page.getByRole('button', { name: 'Hide balances' }).click()

  const cached = await page.evaluate(async () => {
    const { useQueryCache } = await import('/cache.client.ts')
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
    return useQueryCache(pinia).getQueryData(['portfolio', 'Overview', '6M'])
  })

  assert.equal(cached.balance, snapshot.balance)
  assert.equal(cached.trend.range, '6M')
  for (const key of ['hidden', 'filter', 'drawer', 'compared']) assert.ok(!Object.hasOwn(cached, key))
  assert.deepEqual(calls.sort(), ['/api/portfolio/summary?page=Overview', '/api/portfolio/trend?range=6M'])

  const trace = logs.find(line => line.includes('[go-ssr] GET / '))
  assert.match(trace, /network=\S+ requests=2/)
  assert.match(trace, /GET \/api\/portfolio\/summary status=200 time=/)
  assert.match(trace, /GET \/api\/portfolio\/trend status=200 time=/)

  const overview = join(root, 'src/pages/index.go.vue')
  writeFileSync(overview, readFileSync(overview, 'utf8').replace('Total balance', 'Updated balance'))
  await page.getByText('Updated balance').waitFor()

  assert.equal(await page.locator('.balance-main h2').innerText(), '••••••')
  assert.match(await (await get('')).text(), /Updated balance/)

  await page.goto(origin + 'client')
  await mounted()
  await page.getByText('Updated balance').waitFor()
  assert.deepEqual(issues, [])
})
