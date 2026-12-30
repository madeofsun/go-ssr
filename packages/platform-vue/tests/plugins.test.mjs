import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'vite'
import { h } from 'vue'
import { defineApp, definePlugin, getInjections } from '@go-ssr/platform-vue'
import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { renderPage } from '@go-ssr/platform-vue/server'
import { app as piniaApp } from './fixtures/plugin-pinia.mjs'

const application = {
  root: {},
  routes: [{ path: '/', component: {} }],
  middleware: {},
}

test(
  'plugins order filenames alphabetically, overlap opt-in setup and wait for providers',
  { timeout: 5000 },
  async () => {
    const first = Promise.withResolvers()
    const second = Promise.withResolvers()
    const started = []
    const record = key =>
      definePlugin({
        setup() {
          started.push(key)
        },
      })
    const app = defineApp({
      ...application,
      plugins: {
        '1-consumer.go.ts': definePlugin({
          dependsOn: ['10-provider', '11-other'],
          setup(ctx) {
            assert.deepEqual({ ...ctx.injections }, { first: true, second: true })
            started.push('consumer')
          },
        }),
        '11-other.ts': definePlugin({
          parallel: true,
          async setup() {
            started.push('other')
            second.resolve()
            await first.promise
            return { provide: { second: true } }
          },
        }),
        '10-provider.ts': definePlugin({
          parallel: true,
          async setup() {
            started.push('provider')
            first.resolve()
            await second.promise
            return { provide: { first: true } }
          },
        }),
        '3-next.ts': record('3'),
        '02-first.ts': record('2'),
        'unprefixed.ts': record('unprefixed'),
      },
    })

    await app.navigate('/')

    assert.deepEqual(
      started.filter(name => name !== 'consumer'),
      ['2', 'provider', 'other', '3', 'unprefixed'],
    )
    assert.ok(started.indexOf('consumer') > started.indexOf('other'))
  },
)

for (const failing of ['parallel', 'serial']) {
  test(
    `a failed ${failing} plugin cancels sibling setup and preserves the first error`,
    { timeout: 2000 },
    async () => {
      const parent = new AbortController()
      const started = Promise.withResolvers()
      const failure = new Error('provider failed')
      let cleaned = false
      const plugin = mode =>
        definePlugin({
          parallel: mode === 'parallel',
          async setup({ signal }) {
            if (mode === failing) {
              await started.promise
              throw failure
            }

            started.resolve()
            await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))
            cleaned = true
            signal.throwIfAborted()
          },
        })
      const app = defineApp({
        ...application,
        plugins: { 'parallel.ts': plugin('parallel'), 'serial.ts': plugin('serial') },
      })

      await assert.rejects(app.navigate('/', { signal: parent.signal }), {
        message: `Plugin "${failing}" failed during setup: provider failed`,
        cause: failure,
      })

      assert.equal(cleaned, true)
      assert.equal(parent.signal.aborted, false)
    },
  )
}

test('plugin graph errors name the conflicting or blocked registrations', () => {
  const plugin = (name, dependsOn = []) => definePlugin({ name, dependsOn, setup() {} })
  assert.throws(
    () => defineApp({ ...application, plugins: { 'first.ts': plugin('same'), 'second.ts': plugin('same') } }),
    /Duplicate plugin name "same" in first.ts and second.ts/,
  )
  assert.throws(
    () => defineApp({ ...application, plugins: { 'first.ts': plugin('first', ['missing']) } }),
    /Plugin "first" depends on missing plugin "missing"/,
  )
  assert.throws(
    () => defineApp({ ...application, plugins: { 'first.ts': plugin('first', ['first']) } }),
    /Plugin dependency cycle blocks first/,
  )
})

test('plugins initialize before route guards and stay isolated across concurrent renders', async () => {
  const bothStarted = Promise.withResolvers()
  let runs = 0
  let finished = 0
  const app = defineApp({
    ...application,
    routes: [{ path: '/', component: {}, beforeEnter: () => assert.equal(finished, 2) }],
    root: {
      setup() {
        const { run } = getInjections()
        return () => h('p', run)
      },
    },
    plugins: {
      'provider.ts': definePlugin({
        async setup(ctx) {
          const run = ++runs
          if (run === 2) bothStarted.resolve()
          await bothStarted.promise
          finished++
          ctx.publish('fixture:run', run)
          return { provide: { run, credentials: 'server credentials' } }
        },
      }),
    },
  })

  const [first, second] = await Promise.all([app.navigate('/'), app.navigate('/')])
  const a = await renderPage(first)
  const b = await renderPage(second)

  assert.equal(a.html, '<p>1</p>')
  assert.equal(b.html, '<p>2</p>')
  assert.match(a.stateScripts(), /"fixture:run":1/)
  assert.match(b.stateScripts(), /"fixture:run":2/)
  assert.doesNotMatch(a.stateScripts() + b.stateScripts(), /server credentials/)
})

test('duplicate services and hydration keys fail before rendering', async () => {
  const create = plugins => defineApp({ ...application, plugins })
  const provider = () => definePlugin({ setup: () => ({ provide: { service: 1 } }) })
  const publisher = () => definePlugin({ setup: ctx => ctx.publish('public', 1) })
  await assert.rejects(
    create({ 'first.ts': provider(), 'second.ts': provider() }).navigate('/'),
    /Duplicate plugin service/,
  )
  await assert.rejects(
    create({ 'first.ts': publisher(), 'second.ts': publisher() }).navigate('/'),
    /Duplicate hydration key/,
  )
})

test('an external Pinia adapter restores setup and post-render state before browser consumers run', async t => {
  const fixture = fileURLToPath(new URL('./fixtures/plugin-pinia.mjs', import.meta.url))
  const bundle = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, rollupOptions: { input: fixture } },
  })
  const client = bundle.output.find(file => file.type === 'chunk' && file.isEntry)
  const result = await renderPage(await piniaApp.navigate('/'), { serializeStores: false })
  const scripts = result.stateScripts()
  assert.doesNotMatch(scripts, /pinia-state/)
  const native = execFileSync('go', ['run', './fixtures/plugin-pinia'], { cwd: import.meta.dirname, encoding: 'utf8' })
  assert.equal(native, `${scripts}<div id="app">${result.html}</div>`)
  assert.match(scripts, /"external-pinia:stores":{"counter":{"count":7}}/)
  assert.doesNotMatch(scripts, /server credentials|mutated after publishing|<script>window.injected/)

  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'warning' || message.type() === 'error') errors.push(message.text())
  })
  await page.route('http://plugins.test/**', route => {
    if (route.request().url().endsWith(client.fileName)) {
      return route.fulfill({ contentType: 'text/javascript', body: client.code })
    }
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>${native}<script type="module" src="/${client.fileName}"></script>`,
    })
  })

  await page.goto('http://plugins.test/')
  await page.waitForFunction(() => !!document.querySelector('#app').__vue_app__)

  assert.equal(await page.locator('#app p').textContent(), '7')
  assert.equal(await page.evaluate(() => window.ssrNode === document.querySelector('#app p')), true)
  assert.equal(await page.evaluate(() => window.injected), undefined)
  assert.deepEqual(errors, [])
})

test('module and application global guards follow filename order and stop at the first denial', async () => {
  const visited = []
  const guard = (name, allow) =>
    defineRouteMiddleware(async () => {
      visited.push(name)
      return allow
    })
  const app = defineApp({
    ...application,
    middleware: {
      '../src/middleware/z.global.go.ts': guard('z', true),
      'a.global.go.ts': guard('a', true),
      '../src/middleware/b.global.go.ts': guard('b', false),
    },
  })

  const { failure } = await app.navigate('/')

  assert.ok(failure)
  assert.deepEqual(visited, ['a', 'b'])
})

test('Node SSR never initializes browser-only plugins', async () => {
  const calls = []
  const app = defineApp({
    ...application,
    plugins: {
      'local.client.ts': definePlugin({
        setup() {
          calls.push('browser')
        },
      }),
      'other.ts': definePlugin({
        setup() {
          calls.push('shared')
        },
      }),
    },
  })

  await app.navigate('/')

  assert.deepEqual(calls, ['shared'])
})

test(
  'digits sort as text and one provider can unblock its dependent while another runs',
  { timeout: 3000 },
  async () => {
    const order = []
    const background = Promise.withResolvers()
    const app = defineApp({
      ...application,
      plugins: {
        '2-auth.ts': definePlugin({
          setup() {
            order.push('auth')
          },
        }),
        '10-theme.ts': definePlugin({
          setup() {
            order.push('theme')
          },
        }),
        'background.ts': definePlugin({ parallel: true, setup: () => background.promise }),
        'profile.ts': definePlugin({
          dependsOn: ['user'],
          setup() {
            background.resolve()
          },
        }),
        'user.ts': definePlugin({ parallel: true, setup() {} }),
      },
    })
    await app.navigate('/')
    assert.deepEqual(order, ['theme', 'auth'])
  },
)
