import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { chromium } from 'playwright'
import { startRegistry } from '../../scripts/local-registry.mjs'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../../', import.meta.url))
const auth = { Authorization: 'Bearer fixture-session' }

const install = async app => {
  const registry = await startRegistry()
  try {
    writeFileSync(join(app, '.npmrc'), '@go-ssr:registry=' + registry.origin + '/\n')
    await run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: app })

    assert.equal((await fetch(registry.origin + '/-/ping')).status, 200)
    assert.equal((await fetch(registry.origin + '/@go-ssr%2fother')).status, 404)
    assert.equal((await fetch(registry.origin + '/@go-ssr%2fruntime', { method: 'PUT' })).status, 405)

    const source = "import '@go-ssr/platform-vue/server'\nimport '@go-ssr/runtime/async'"
    await run(process.execPath, ['--input-type=module', '--eval', source], { cwd: app })

    const lock = JSON.parse(readFileSync(join(app, 'package-lock.json'), 'utf8'))
    for (const name of ['compiler', 'compiler-vue', 'runtime', 'platform-vue']) {
      const pkg = lock.packages['node_modules/@go-ssr/' + name]
      assert.equal(new URL(pkg.resolved).origin, registry.origin)
      assert.match(pkg.integrity, /^sha512-/)
    }
  } finally {
    await registry.close()
  }
}

const start = async (t, app, binary = './dist/hello', args = []) => {
  const server = spawn(binary, args, { cwd: app, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
  })

  const lines = createInterface({ input: server.stdout })
  const [origin] = await Promise.race([
    once(lines, 'line', { signal: AbortSignal.timeout(10000) }),
    once(server, 'exit').then(() => {
      throw new Error('Go consumer exited before listening')
    }),
  ])
  return origin
}

const checkAssets = async (origin, html) => {
  const paths = [...html.matchAll(/(?:src|href)="(\/__static\/[^"]+|\/icon\.svg)"/g)].map(match => match[1])
  for (const extension of ['js', 'css', 'svg', 'txt']) {
    assert.ok(
      paths.some(path => path.endsWith('.' + extension)),
      'missing ' + extension,
    )
  }

  for (const path of paths) {
    const url = new URL(path, origin)
    const response = await fetch(url)
    assert.equal(response.status, 200, path)
    assert.equal(response.headers.get('content-encoding'), null)
    if (path.endsWith('.js') || path.endsWith('.css')) {
      assert.match(response.headers.get('cache-control'), /immutable/)
    } else {
      assert.equal(response.headers.get('cache-control'), 'no-cache')
    }
    assert.ok((await response.arrayBuffer()).byteLength)
    const tag = response.headers.get('etag')
    assert.ok(tag)
    const cached = await fetch(url, { headers: { 'If-None-Match': tag } })
    assert.equal(cached.status, 304, path)
  }
}

const pinColada = async app => {
  const manifest = join(app, 'package.json')
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
  // Use the workspace's locked Colada version in an isolated install, even
  // when npm's release-age policy excludes a recent version from resolution.
  const source = join(root, 'packages/platform-vue/node_modules/@pinia/colada')
  const { stdout } = await run('npm', ['pack', '--ignore-scripts', '--silent', '--json', source], { cwd: app })
  const [archive] = JSON.parse(stdout)
  pkg.dependencies['@pinia/colada'] = 'file:' + archive.filename
  writeFileSync(manifest, JSON.stringify(pkg))
}

const buildApp = async (t, serviceOrigin) => {
  const withQueries = serviceOrigin !== undefined
  const app = mkdtempSync(join(tmpdir(), 'go-ssr-consumer-'))
  t.after(() => rmSync(app, { recursive: true, force: true }))
  cpSync(new URL('./testdata/', import.meta.url), app, { recursive: true })
  if (withQueries) {
    cpSync(new URL('./colada/', import.meta.url), app, { recursive: true })
  }
  await pinColada(app)
  await install(app)
  assert.ok(existsSync(join(app, 'node_modules/@pinia/colada')))

  const options = { cwd: app, env: { ...process.env, GOWORK: 'off' } }
  await run('go', ['mod', 'edit', '-replace=github.com/madeofsun/go-ssr=' + root], options)
  await run('npm', ['run', 'build'], options)
  await run(process.execPath, ['platform/generate.mjs', '--check'], options)
  return start(t, app, './dist/hello', withQueries ? [serviceOrigin] : [])
}

const navigate = (page, path) =>
  page.evaluate(async target => {
    const router = document.querySelector('#app').__vue_app__.config.globalProperties.$router
    const failure = await router.push(target)
    return [!!failure, router.currentRoute.value.fullPath]
  }, path)

test('an external Go host mounts authenticated Vue handlers beside its API', async t => {
  const origin = await buildApp(t)

  const api = await fetch(origin + '/api/health')
  assert.equal(api.status, 200)
  assert.equal(await api.text(), 'ok')
  assert.equal((await fetch(origin)).status, 401)
  assert.equal((await fetch(origin + '/__data/')).status, 401)

  const response = await fetch(origin, { headers: auth })
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.ok(html.includes('<button id="greet" title="Greeting">Hello 0</button>'))
  assert.match(html, /Loading editor/)
  assert.doesNotMatch(html, /<textarea/)
  await checkAssets(origin, html)

  const navigation = await fetch(origin + '/__data/?item=a%2Fb&item=2', { headers: auth })
  assert.equal(navigation.status, 200)
  assert.equal(navigation.headers.get('content-type'), 'application/json')
  assert.equal(navigation.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await navigation.json(), { data: { path: '/' } })
  assert.equal((await fetch(origin + '/?preview=1', { headers: auth })).status, 404)
  const blockedNavigation = await fetch(origin + '/__data/?preview=1', { headers: auth })
  assert.equal(blockedNavigation.status, 404)
  assert.deepEqual(await blockedNavigation.json(), { error: { status: 404, message: 'Not Found' } })

  const denied = await fetch(origin + '/?denied=1', { headers: auth })
  assert.equal(denied.status, 403)
  assert.equal((await denied.text()).trim(), 'Access denied')

  const deniedNavigation = await fetch(origin + '/__data/?denied=1', { headers: auth })
  assert.equal(deniedNavigation.status, 403)
  assert.deepEqual(await deniedNavigation.json(), { error: { status: 403, message: 'Access denied' } })

  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ extraHTTPHeaders: auth })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text())
  })

  const blocked = await page.goto(origin + '/#blocked')
  assert.ok((await blocked.text()).includes('<button id="greet" title="Greeting">Hello 0</button>'))
  await page.getByText('Navigation blocked.').waitFor()

  const initial = '/?item=a%2Fb&item=2#details'
  await page.goto(origin + initial)
  await page.getByRole('textbox', { name: 'Message' }).waitFor({ timeout: 5000 })
  await page.getByRole('button', { name: 'Hello 0' }).click()
  await page.getByRole('button', { name: 'Hello 1' }).waitFor()
  assert.equal(await page.locator('#greet').getAttribute('title'), 'Greeting')
  assert.equal(await page.locator('#greet').getAttribute('label'), null)

  assert.deepEqual(await navigate(page, '/?preview=1'), [false, '/?preview=1'])
  assert.deepEqual(await navigate(page, initial), [true, '/?preview=1'])
  assert.deepEqual(errors, [])
})

const checkProductLoaders = async (t, page, origin, nativeRequests, browserRequests) => {
  const calls = []
  page.on('request', request => {
    if (request.url().startsWith(origin + '/__data/')) {
      calls.push(JSON.parse(request.headers()['x-route-loaders']).sort())
    }
  })
  nativeRequests.length = 0
  browserRequests.length = 0

  const result = await page.goto(origin + '/products/1')
  assert.equal(result.status(), 200)
  const html = await result.text()
  assert.match(html, /id="loader-state"/)
  assert.match(html, /<p>from 1<\/p>/)
  await page.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__)
  assert.deepEqual(nativeRequests.sort(), ['1', 'catalog', 'from 1USD'])
  assert.deepEqual(calls, [])
  assert.deepEqual(browserRequests, [])

  const step = async (path, selected, reads, layoutReads = []) => {
    nativeRequests.length = 0
    calls.length = 0
    const start = performance.now()
    assert.deepEqual(await navigate(page, path), [false, path])
    const elapsed = performance.now() - start
    assert.deepEqual(calls, selected.length ? [selected] : [])
    assert.deepEqual(nativeRequests.sort(), reads.sort())
    if (layoutReads.length) await page.getByRole('heading', { name: 'from browser layout' }).waitFor()
    assert.deepEqual(browserRequests, layoutReads)
    return elapsed
  }

  await step('/products/1?tab=details', [], [])
  const chained = await step('/products/1?currency=EUR', ['product'], ['1', 'from 1EUR'])
  const combined = await step(
    '/products/2?currency=JPY&region=asia',
    ['catalog', 'product'],
    ['2', 'from 2JPY', 'asia'],
  )
  await page.getByText('from 2', { exact: true }).waitFor()
  const independent = await step('/products/local', ['catalog', 'product'], ['local', 'catalog'])
  await step('/products/local?currency=CHF', [], [])
  t.diagnostic(
    `Browser navigation in ms (one round trip each), dependent pair ${chained.toFixed(1)}, independent pair ${independent.toFixed(1)}, both loaders with three reads ${combined.toFixed(1)}`,
  )

  await step('/products/3?currency=CHF', ['product'], ['3', 'from 3CHF'])
  await step('/products/3?currency=GBP', ['product'], ['3', 'from 3GBP'])
  const slowRequest = page.waitForRequest('**/__data/products/slow')
  const slow = navigate(page, '/products/slow')
  await slowRequest
  assert.deepEqual(await navigate(page, '/products/latest'), [false, '/products/latest'])
  const [superseded] = await slow
  assert.equal(superseded, true)
  await page.getByText('from latest', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, '/products/latest')
  assert.deepEqual(browserRequests, [])

  const checkSetup = async (target, layoutReads) => {
    await step('/slowsetup/' + target, ['slowsetup'], [target], layoutReads)
    await page.locator('body[data-query-ready="' + target + '"]').waitFor()
    await page.evaluate(() => new Promise(requestAnimationFrame))
    assert.deepEqual(browserRequests, layoutReads)
    const accepted = await page.locator('#accepted').innerText()
    assert.equal(accepted.trim(), target === 'Error' ? 'error' : 'success from catalog')

    browserRequests.length = 0
    await page.evaluate(key => window.refreshGreeting(key), target)
    await page.evaluate(key => window.invalidateGreeting(key), target)
    assert.deepEqual(browserRequests, [target, target])
    browserRequests.length = 0
  }

  // Both success and failure must survive a suspended layout and a reused one.
  await checkSetup('catalog', ['layout'])
  await checkSetup('Error', [])
  await page.goto(origin + '/products/local')
  await page.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__)
  await checkSetup('Error', ['layout'])
  await checkSetup('catalog', [])

  await step('/products/local', ['catalog', 'product'], ['catalog', 'local'])
  const layout = Promise.withResolvers()
  await page.route('**/api/greeting?target=layout', async route => {
    await layout.promise
    await route.fallback()
  })
  const started = page.waitForRequest('**/api/greeting?target=layout')
  await step('/slowsetup/previous', ['slowsetup'], ['previous'])
  await started
  await step('/slowsetup/latest', ['slowsetup'], ['latest'])
  layout.resolve()
  await page.locator('body[data-query-ready="latest"]').waitFor()
  await page.evaluate(() => new Promise(requestAnimationFrame))
  assert.deepEqual(browserRequests, ['layout'])
  assert.equal(await page.locator('#accepted').innerText(), 'success from latest')
}

test('an external Colada app hydrates settled queries once and follows reactive keys', async t => {
  const nativeRequests = []
  const service = createServer(async (request, response) => {
    const target = new URL(request.url, 'http://localhost').searchParams.get('target')
    nativeRequests.push(target)
    if (target === 'slow') await delay(500)
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify({ label: target === 'Error' ? 'private loader error' : 'from ' + target }))
  })
  service.listen(0, '127.0.0.1')
  await once(service, 'listening')
  t.after(() => new Promise(resolve => service.close(resolve)))

  const origin = await buildApp(t, 'http://127.0.0.1:' + service.address().port)
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ extraHTTPHeaders: auth })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (['warning', 'error'].includes(message.type())) errors.push(message.text())
  })
  const browserRequests = []
  await page.route('**/api/greeting?*', route => {
    const target = new URL(route.request().url()).searchParams.get('target')
    browserRequests.push(target)
    return route.fulfill({ json: { label: 'from browser ' + target } })
  })

  const checkHead = async (target, title = target) => {
    assert.equal(await page.title(), title)
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), 'Greeting ' + target)
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), '/' + target)
  }
  const checkGreeting = async (target, greeting) => {
    await checkHead(target, greeting)
    assert.equal(await page.locator('meta[property="og:site_name"]').getAttribute('content'), target)
    assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), greeting)
  }
  const getEntries = html => JSON.parse(html.match(/id="colada-state">(.+?)<\/script>/)[1])
  const cold = await page.goto(origin + '/Cold')
  assert.match(await cold.text(), /<output>pending \/ success<\/output>/)
  await page.locator('body[data-query-ready="Cold"]').waitFor()
  assert.equal(await page.locator('output').textContent(), 'pending / success')
  await checkGreeting('Cold', 'from Cold')
  assert.deepEqual(nativeRequests, ['Cold'])
  assert.deepEqual(browserRequests, [])
  assert.deepEqual(errors, [])
  nativeRequests.length = 0

  const response = await page.goto(origin + '/Go')
  const html = await response.text()
  assert.equal(response.status(), 200)
  assert.match(html, /<title[^>]*>from Go<\/title>/)
  assert.match(html, /<meta property="og:site_name" content="Go">/)
  assert.match(html, /<meta property="og:title" content="from Go">/)
  assert.match(html, /<button>from Go 0<\/button>/)
  assert.match(html, /<p>from Go is idle<\/p>/)
  const entries = getEntries(html)
  assert.equal(entries.length, 1)
  assert.deepEqual(entries[0].key, ['hello', '</script>&', 'Go'])
  assert.equal(entries[0].data, 'from Go')
  assert.doesNotMatch(html, /pinia-initialized|setup-data|_pc_query/)
  await page.locator('body[data-query-ready="Go"]').waitFor()
  assert.equal(await page.locator('output').textContent(), 'success / success')
  await page.getByRole('button', { name: 'from Go 0' }).click()
  await page.getByRole('button', { name: 'from Go 1' }).waitFor()
  await checkGreeting('Go', 'from Go')
  assert.deepEqual(nativeRequests, ['Go'])
  assert.deepEqual(browserRequests, [])

  // Later zero-freshness reads refetch while the reused button keeps its local count.
  assert.deepEqual(await navigate(page, '/Vue'), [false, '/Vue'])
  await page.getByRole('button', { name: 'from browser Vue 1' }).waitFor()
  await checkGreeting('Vue', 'from browser Vue')

  await page.goBack()
  await page.getByRole('button', { name: 'from browser Go 1' }).waitFor()
  await checkGreeting('Go', 'from browser Go')

  await page.goForward()
  await page.getByRole('button', { name: 'from browser Vue 1' }).waitFor()
  await checkGreeting('Vue', 'from browser Vue')
  assert.deepEqual(await navigate(page, '/Go'), [false, '/Go'])
  await page.getByRole('button', { name: 'from browser Go 1' }).waitFor()
  await checkGreeting('Go', 'from browser Go')
  assert.ok(browserRequests.includes('Vue'))
  assert.ok(browserRequests.includes('Go'))

  const failed = await page.goto(origin + '/Error')
  const failedHTML = await failed.text()
  assert.equal(failed.status(), 200)
  assert.match(failedHTML, /<title[^>]*>Greeting unavailable<\/title>/)
  assert.match(failedHTML, /<p>Greeting unavailable<\/p>/)
  assert.match(failedHTML, /<meta property="og:title" content="Greeting unavailable">/)
  assert.match(failedHTML, /<p>Query failed<\/p>/)
  assert.doesNotMatch(failedHTML, /private loader error|_pc_query/)
  assert.match(failedHTML, /<output>pending \/ error<\/output>/)
  const failure = getEntries(failedHTML)
  assert.equal(failure.length, 1)
  assert.equal(failure[0].error, true)
  assert.equal('data' in failure[0], false)
  await page.locator('body[data-query-ready="Error"]').waitFor()
  assert.equal(await page.locator('output').textContent(), 'pending / error')
  await page.getByText('Query status error').waitFor()
  assert.deepEqual(nativeRequests, ['Go', 'Error'])
  assert.equal(browserRequests.includes('Error'), false)

  assert.deepEqual(await navigate(page, '/Vue'), [false, '/Vue'])
  assert.deepEqual(await navigate(page, '/Error'), [false, '/Error'])
  await page.getByRole('button', { name: 'from browser Error 0' }).waitFor()
  assert.ok(browserRequests.includes('Error'))

  nativeRequests.length = 0
  browserRequests.length = 0
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') window.initialParagraphs = [...document.querySelectorAll('main p')]
    })
  })
  const siblings = await page.goto(origin + '/siblings')
  assert.equal(siblings.status(), 200)
  const documentHTML = await siblings.text()
  assert.match(documentHTML, /<title[^>]*>inner<\/title>/)
  assert.match(documentHTML, /content="Greeting inner"/)
  assert.match(documentHTML, /href="\/inner"/)
  await page.locator('body[data-sibling="ready"][data-inner="ready"]').waitFor()
  await checkHead('inner')
  assert.deepEqual(nativeRequests.sort(), ['description', 'first', 'inner', 'last', 'sibling', 'title'])
  assert.deepEqual(browserRequests, [])
  assert.equal(await page.getByText('from sibling', { exact: true }).count(), 1)
  assert.equal(await page.getByText('from inner', { exact: true }).count(), 1)

  assert.ok(await page.evaluate(() => window.initialParagraphs.every(node => node.isConnected)))

  await checkProductLoaders(t, page, origin, nativeRequests, browserRequests)

  nativeRequests.length = 0
  browserRequests.length = 0
  const pair = await page.goto(origin + '/pair')
  const pairHTML = await pair.text()
  assert.match(pairHTML, /<title data-go-ssr-default="Hello">Hello \| Shop<\/title>/)
  assert.match(pairHTML, /<p>from first \/ from second \/ false<\/p>/)
  assert.match(pairHTML, /<output>empty \/ <\/output>/)
  await page.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__)
  await page.getByText('empty / from browser browser', { exact: true }).waitFor()
  assert.equal(await page.title(), 'Hello | Shop')
  assert.deepEqual(nativeRequests.sort(), ['first', 'from first!', 'second'])
  assert.deepEqual(browserRequests, ['browser'])
  await page.getByText('from from first!', { exact: true }).waitFor()
  const redirect = await fetch(origin + '/pair?action=redirect', { headers: auth, redirect: 'manual' })
  assert.equal(redirect.status, 302)
  assert.equal(redirect.headers.get('location'), '/Go')
  const named = await fetch(origin + '/pair?action=named', { headers: auth, redirect: 'manual' })
  assert.equal(named.headers.get('location'), '/Vue')
  assert.deepEqual(await navigate(page, '/pair?action=cancel'), [true, '/pair'])
  assert.deepEqual(await navigate(page, '/pair?action=redirect'), [false, '/Go'])
  assert.deepEqual(await navigate(page, '/pair'), [false, '/pair'])
  await page.getByText('from browser browser / from browser browser', { exact: true }).waitFor()
  await page.waitForFunction(() => document.title === 'Hello | Shop')
  assert.deepEqual(errors, [])
})

test('a consumer project type-checks before its first native build and previews SSR', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'go-ssr-consumer-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const app = join(parent, 'site')
  cpSync(join(root, 'tests/consumer/fixture'), app, { recursive: true })

  await pinColada(app)
  await install(app)
  const options = { cwd: app, env: { ...process.env, GOWORK: 'off' } }
  await run('go', ['mod', 'edit', '-replace=github.com/madeofsun/go-ssr=' + root], options)
  const typecheck = () => run('npm', ['run', 'typecheck'], options)
  await typecheck()
  assert.equal(existsSync(join(app, '.go-ssr/go')), false)

  mkdirSync(join(app, 'src/plugins'))
  writeFileSync(
    join(app, 'src/plugins/dialog.client.ts'),
    'export default { setup: () => ({ provide: { dialog: true } }) }',
  )
  const probe = join(app, 'src/probe.ts')
  writeFileSync(
    probe,
    `import type { SharedContext, BrowserContext, RouteName } from '../.go-ssr/application'
declare const shared: SharedContext
declare const client: BrowserContext
const route: RouteName = 'home'
client.dialog
shared.dialog`,
  )
  await assert.rejects(
    typecheck(),
    error =>
      /probe.ts\(6,8\).*Property 'dialog' does not exist/.test(error.stdout) && !error.stdout.includes('probe.ts(5,'),
  )
  rmSync(probe)
  rmSync(join(app, 'src/plugins/dialog.client.ts'))

  writeFileSync(
    join(app, 'src/plugins/01-config.go.ts'),
    `
import { definePlugin } from '@go-ssr/platform-vue'
export default definePlugin({
  name: 'config',
  async setup(ctx) {
    ctx.publish('label', 'from Go')
    return { provide: { label: 'hello', privateLabel: 'not-in-html' } }
  }
})
`,
  )
  writeFileSync(
    join(app, 'src/plugins/02-summary.go.ts'),
    `
import { definePlugin } from '@go-ssr/platform-vue'
export default definePlugin({
  dependsOn: ['config'],
  setup(ctx) {
    const copy = ctx.injections.label
    ctx.afterRender('summary', () => copy)
    const services = { copy }
    return { provide: services }
  }
})
`,
  )
  writeFileSync(
    join(app, 'src/plugins/session.go'),
    `package plugins

import (
  "fmt"
  "context"
  platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
)

type Profile struct { Name string }
type User struct { Name string; Reports []User }

var PluginSession = platform.Plugin{
  Setup: func(ctx *platform.PluginContext) (platform.Services, error) {
    return platform.Services{
      "answer": float64(42),
      "user": map[string]any{"name": "Sam"},
      "read": func(ctx context.Context, user string) (string,error) { return "Hello " + user,ctx.Err() },
      "featured": []User{{Name:"Sam"}},
      "users": func(ctx context.Context, users []User) ([]User,error) {
        return append(users, User{Name:"Go", Reports:users}),ctx.Err()
      },
      "profile": func(user *Profile) *Profile { return user },
      "formatPrice": func(n float64) string { return fmt.Sprintf("USD %g", n) },
    }, ctx.Publish("session", "public session")
  },
}
`,
  )
  writeFileSync(join(app, 'src/price.ts'), "export const formatPrice = (value: number) => 'USD ' + String(value)")
  writeFileSync(
    join(app, 'src/plugins/session.ts'),
    `import { definePlugin } from '@go-ssr/platform-vue'
import { formatPrice } from '../price'
type User = {
  name: string
  reports: User[]
}
export default definePlugin({
  dependsOn: ['02-summary'],
  setup(ctx) {
    document.title = [ctx.read('label'), ctx.read('session'), ctx.injections.copy].join(' / ')
    const profile = (user: { name: string } | null) => user
    const read = async (name: string) => 'Browser ' + name
    const featured: User[] = [{ name: 'Sam', reports: [] }]
    const users = async (input: User[]): Promise<User[]> => [...input, { name: 'Browser', reports: input }]
    const services = { answer: 42, user: { name: 'Sam' }, formatPrice, profile, read, featured, users }
    return { provide: services }
  }
})`,
  )
  mkdirSync(join(app, 'src/middleware'), { recursive: true })
  writeFileSync(
    join(app, 'src/middleware/deny.global.go.ts'),
    `
import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { createError } from '@go-ssr/runtime/errors'

export default defineRouteMiddleware(async to => {
  if (to.query.denied === '1') throw createError({ status: 403, statusText:'Forbidden',message: 'Access denied' })
})
`,
  )
  writeFileSync(
    join(app, 'src/pages/details.go.vue'),
    `<script setup lang="ts">
import { useHead } from '@unhead/vue'
definePage({ name: 'details' })
useHead({ title: 'Initial', meta: [{ name: 'description', content: 'superseded' }] })
useHead({
  title: 'Details & notes',
  meta: [{ name: 'description', content: 'Public <notes>' }],
  link: [{ rel: 'canonical', href: '/details' }, { rel: 'canonical', href: '/details' }],
})
</script>
<template><p>Details</p></template>`,
  )
  const page = join(app, 'src/pages/index.go.vue')
  writeFileSync(
    join(app, 'src/pages/hero.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg"><title>' + 'X'.repeat(5000) + '</title></svg>',
  )
  writeFileSync(join(app, 'src/pages/dot.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>')
  const config = join(app, 'go-ssr.config.ts')
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace('  root:', "  sharedSources:['src/composables/label.go.ts'],\n  root:"),
  )
  mkdirSync(join(app, 'src/composables'))
  writeFileSync(
    join(app, 'src/composables/label.go.ts'),
    `export function labelForUser():string {
      return $injections.profile({name:$injections.user.name})?.name ?? 'missing'
    }
    export async function welcome(): Promise<string> {
      const greeting = await $injections.read($injections.user.name)
      return greeting + ' / ' + labelForUser() + ' / ' + $injections.label
    }`,
  )
  mkdirSync(join(app, 'src/components'), { recursive: true })
  writeFileSync(
    join(app, 'src/components/Welcome.go.vue'),
    `<script setup lang="ts">
    import {welcome} from '../composables/label.go'
    type User = {
      name: string
      reports: User[]
    }
    const title = await $injections.read('Sam')
    const message = await welcome()
    const users: User[] = await $injections.users($injections.featured)
  </script><template><b>{{ title }}</b><i>{{ message }}</i><em v-for="user in users" :key="user.name">{{ user.name }} ({{ user.reports.length }})</em></template>`,
  )
  const original = readFileSync(page, 'utf8')
    .replace(
      'definePage(',
      `
import Welcome from '../components/Welcome.go.vue'
import hero from './hero.svg?preload'
import {labelForUser} from '../composables/label.go'
const userLabel=labelForUser()
const services = $injections
const { answer } = $injections
const label = $injections.label
definePage(`,
    )
    .replace(
      '</h1>',
      '</h1><Suspense><Welcome/></Suspense><p>{{ services.copy }} {{ answer }} {{ label }} {{ $injections.user.name }} {{userLabel}} {{ $injections.formatPrice(100) }}</p><img :src="hero"><img src="./dot.svg">',
    )
  writeFileSync(page, original.replace("name: 'home'", "name: 'home', meta: {layout:'missing'}"))
  await assert.rejects(typecheck(), /Unknown layout missing/)
  writeFileSync(page, original)

  await run('npm', ['run', 'build'], options)
  await run('npm', ['run', 'generate', '--', '--check'], options)
  const origin = await start(t, app, './dist/server', ['-addr', '127.0.0.1:0'])
  const response = await fetch(origin)
  assert.equal(response.status, 200)
  const html = await response.text()
  assert.match(html, /<b>Hello Sam<\/b>/)
  assert.match(html, /<i>Hello Sam \/ Sam \/ hello<\/i>/)
  assert.match(html, /<em>Sam \(0\)<\/em><em>Go \(1\)<\/em>/)
  assert.match(html, /<h1>Hello from Go<\/h1>/)
  assert.match(html, /<p>hello 42 hello Sam Sam USD 100<\/p>/)
  assert.match(html, /<img src="data:image\/svg/)
  const hero = html.match(/<img src="(\/__static\/[^"]+\.svg)"/)?.[1]
  assert.ok(hero, html.slice(0, 1200))
  assert.ok(html.includes('rel="preload" href="' + hero + '" as="image"'))
  assert.doesNotMatch(html, /not-in-html/)
  assert.deepEqual(JSON.parse(html.match(/id="plugin-state">(.+?)<\/script>/)[1]), {
    label: 'from Go',
    session: 'public session',
    summary: 'hello',
  })

  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const tab = await browser.newPage()
  await tab.goto(origin)
  await tab.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__)
  assert.equal(await tab.title(), 'from Go / public session / hello')

  assert.equal(await tab.locator('#app b').textContent(), 'Hello Sam')
  assert.equal(await tab.locator('#app i').textContent(), 'Hello Sam / Sam / hello')
  assert.deepEqual(await tab.locator('#app em').allTextContents(), ['Sam (0)', 'Go (1)'])
  assert.equal(await tab.locator('#app p').textContent(), 'hello 42 hello Sam Sam USD 100')

  const details = await (await fetch(origin + '/details')).text()
  assert.equal(details.match(/<title\b/g)?.length, 1)
  assert.match(details, /Details &amp; notes<\/title>/)
  assert.match(details, /Public &lt;notes&gt;/)
  assert.doesNotMatch(details, /superseded/)
  assert.equal(details.match(/rel="canonical"/g)?.length, 1)
  await navigate(tab, '/details')
  await tab.waitForFunction(() => document.title === 'Details & notes')
  assert.equal(await tab.locator('meta[name=description]').count(), 1)
  assert.equal(await tab.locator('link[rel=canonical]').count(), 1)
  await navigate(tab, '/')
  await tab.waitForFunction(() => !document.head.querySelector('meta[name=description], link[rel=canonical]'))
  assert.equal(await tab.title(), 'from Go / public session / hello')

  await tab.getByText('Browser Sam', { exact: true }).waitFor({ timeout: 5000 })
  await tab.getByText('Browser Sam / Sam / hello', { exact: true }).waitFor({ timeout: 5000 })
  assert.deepEqual(await tab.locator('#app em').allTextContents(), ['Sam (0)', 'Browser (1)'])
  await assert.rejects(navigate(tab, '/?denied=1'), /Access denied/)
  await tab.getByRole('heading', { name: '403' }).waitFor()
  const denied = await tab.goto(origin + '/?denied=1')
  assert.equal(denied.status(), 403)
  const failure = await denied.text()
  assert.match(failure, /<h1>403<\/h1>/)
  assert.match(failure, /<small>Forbidden<\/small>/)
  assert.doesNotMatch(failure, /plugin-state|privateLabel|not-in-html|public session/)
  await tab.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__)
  assert.equal(await tab.locator('main p').textContent(), 'Access denied')
})
