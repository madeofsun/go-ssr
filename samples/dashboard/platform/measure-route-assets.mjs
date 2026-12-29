import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, cpus } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'
import { generate } from '@go-ssr/platform-vue/generate'
import { projectVite } from '@go-ssr/platform-vue/vite'
import { project } from './project.ts'
import { routeFixture } from './route-fixture.mjs'

const paths = { Overview: '/', Holdings: '/holdings', Transactions: '/transactions', Watchlist: '/watchlist' }
const modes = ['async', 'sync']
const rounds = 7
const copies = Number(process.env.ROUTE_COPIES ?? 1)
assert.ok(Number.isInteger(copies) && copies >= 1 && copies <= 100, 'ROUTE_COPIES must be an integer from 1 to 100')
const state = routeFixture(copies)
const holdings = state.positions.filter(asset => asset.units !== 0).length
const expectedRows = {
  Overview: holdings,
  Holdings: holdings,
  Watchlist: state.positions.filter(asset => asset.watched).length,
  Transactions: state.trades.length,
}
const workspace = fileURLToPath(new URL('../../../', import.meta.url))
const client = fileURLToPath(new URL('dist/client', project.root))
mkdirSync(join(workspace, 'dist'), { recursive: true })
const scratch = mkdtempSync(join(workspace, 'dist/route-assets-'))
const saved = join(scratch, 'client')
const children = []
const fixture = join(scratch, 'fixture.json')
writeFileSync(fixture, JSON.stringify({ state }))
console.log('Rows per route', expectedRows)

const server = async binary => {
  const process = spawn(binary, ['-addr', '127.0.0.1:0', '-fixture', fixture], { cwd: workspace })
  children.push(process)
  const [origin] = await Promise.race([
    once(createInterface({ input: process.stdout }), 'line'),
    once(process, 'exit').then(([code]) => {
      throw new Error(`Dashboard exited with ${code}`)
    }),
  ])
  return origin
}

const measure = async (browser, origin, name, directory, matched) => {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    const requests = []
    const errors = []
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 40,
      downloadThroughput: 1_250_000,
      uploadThroughput: 625_000,
    })
    cdp.on('Network.requestWillBeSent', ({ request, initiator }) => {
      const url = new URL(request.url)
      if (url.origin === origin) requests.push({ path: url.pathname, initiator: initiator.type, source: initiator.url })
    })
    page.on('response', response => {
      if (!response.ok()) errors.push(`${response.status()} ${response.url()}`)
    })
    page.on('requestfailed', request => errors.push(request.url()))
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (/hydration.*mismatch/i.test(message.text())) errors.push(message.text())
    })

    await page.addInitScript(() => {
      document.addEventListener('readystatechange', () => {
        if (document.readyState !== 'interactive') return
        const title = document.querySelector('#app h1')
        Object.defineProperty(document.getElementById('app'), '__vue_app__', {
          configurable: true,
          set(app) {
            Object.defineProperty(this, '__vue_app__', { configurable: true, writable: true, value: app })
            if (document.querySelector('#app h1') === title) performance.mark('hydrated')
          },
        })
      })
    })

    const response = await page.goto(origin + paths[name], { waitUntil: 'networkidle' })
    assert.equal(response.status(), 200)
    assert.equal(await page.locator('#app h1').textContent(), name)
    assert.equal(await page.locator('tbody tr').count(), expectedRows[name])
    assert.deepEqual(errors, [])

    const { modules, styles } = matched[name] ?? { modules: [], styles: [] }
    const expected = [...modules, ...styles]
    const head = (await response.text()).split('</head>')[0]
    for (const path of expected) {
      assert.ok(head.includes(`href="${path}"`), path)
      const downloads = requests.filter(request => request.path === path)
      assert.equal(downloads.length, 1, path)
      assert.ok(downloads[0].initiator === 'parser' || downloads[0].source === 'about:client', path)
    }
    const shell = readFileSync(join(directory, 'index.html'), 'utf8')
    for (const { path } of requests) {
      if (/^\/__static\/.*\.(js|css)$/.test(path)) {
        assert.ok(expected.includes(path) || shell.includes(`"${path}"`), path)
      }
    }

    const metrics = await page.evaluate(() => ({
      bytes: [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')]
        .filter(resource => new URL(resource.name).origin === location.origin)
        .reduce((total, resource) => total + resource.encodedBodySize, 0),
      ms: performance.getEntriesByName('hydrated')[0]?.startTime,
    }))
    assert.ok(metrics.ms > 0)

    return { ...metrics, requests }
  } finally {
    await context.close()
  }
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

let browser
if (existsSync(client)) renameSync(client, saved)
try {
  const setups = {}
  for (const mode of modes) {
    const config = projectVite(await generate({ ...project, importMode: mode }, { typesOnly: true }))
    await build({ ...config, configFile: false })
    const binary = join(scratch, mode)
    execFileSync(
      'go',
      ['build', '-trimpath', '-tags', 'dashboard,dashboardbench', '-o', binary, './samples/dashboard/platform'],
      {
        cwd: workspace,
        stdio: 'inherit',
      },
    )
    const directory = join(scratch, mode + '-client')
    renameSync(client, directory)
    const matched = JSON.parse(readFileSync(join(directory, 'route-assets.json')))
    if (mode === 'async') {
      for (const name of Object.keys(paths)) assert.ok(matched[name]?.modules.length, name)
    } else {
      assert.deepEqual(matched, {})
    }
    setups[mode] = { origin: await server(binary), directory, matched }
  }

  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  console.log(cpus()[0].model, availableParallelism(), 'logical CPUs, Chromium', browser.version())

  const summary = []
  const trace = {}
  for (const name of Object.keys(paths)) {
    const samples = { async: [], sync: [] }
    for (let round = 0; round < rounds; round++) {
      for (const mode of round % 2 ? ['sync', 'async'] : modes) {
        const { origin, directory, matched } = setups[mode]
        samples[mode].push(await measure(browser, origin, name, directory, matched))
      }
    }
    trace[name] = samples
    for (const mode of modes) {
      const ms = samples[mode].map(sample => sample.ms)
      summary.push({
        page: name,
        mode,
        bytes: median(samples[mode].map(sample => sample.bytes)),
        'median ms': median(ms).toFixed(1),
        'min ms': Math.min(...ms).toFixed(1),
        'max ms': Math.max(...ms).toFixed(1),
      })
    }
  }

  console.table(summary)
  if (process.env.ROUTE_TRACE) writeFileSync(process.env.ROUTE_TRACE, JSON.stringify(trace, null, 2))
} finally {
  await browser?.close()
  for (const child of children) child.kill()
  if (existsSync(client)) rmSync(client, { recursive: true })
  if (existsSync(saved)) renameSync(saved, client)
  rmSync(scratch, { recursive: true })
}
