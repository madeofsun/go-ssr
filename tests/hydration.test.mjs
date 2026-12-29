import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { defineApp } from '@go-ssr/platform-vue'
import { renderPage } from '@go-ssr/platform-vue/server'
import { publicState, render } from '../samples/playground/dist/server/entry-server.js'
import { referenceServer } from '../samples/playground/platform/server.mjs'
import { checkEmbeddedAssets, checkNotices } from './embedded-assets.mjs'
import { cases } from './cases.mjs'

const client = new URL('../samples/playground/dist/client/', import.meta.url)
const routeAssets = JSON.parse(readFileSync(new URL('route-assets.json', client)))
const template = readFileSync(new URL('index.html', client), 'utf8')

const initialLinks = ({ modules, styles }) =>
  modules.map(path => `<link rel="modulepreload" crossorigin href="${path}">`).join('') +
  styles.map(path => `<link rel="stylesheet" href="${path}">`).join('')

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
    once(child, 'exit').then(([code]) => {
      throw new Error('Go preview exited with ' + code)
    }),
  ])
  nativeURL = url
  browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
})
after(() => child?.kill())
after(() => browser?.close())

test('concurrent navigations own separate store records and require no initialization metadata', async () => {
  const app = defineApp({ root: { render: () => null }, routes: [{ path: '/', component: {} }], middleware: {} })
  const stores = { counter: { value: 0 } }
  const [a, b] = await Promise.all([app.navigate('/', { stores }), app.navigate('/', { stores })])
  a.pinia.state.value.counter.value = 1
  assert.equal(b.pinia.state.value.counter.value, 0)
  assert.equal(stores.counter.value, 0)
  const rendered = await renderPage(b)
  assert.equal(
    rendered.stateScripts(),
    '<script type="application/json" id="pinia-state">{"counter":{"value":0}}</script>',
  )
})

test('embedded playground assets negotiate compression and caching', () => checkEmbeddedAssets(nativeURL + '/reading'))

test('embedded playground includes dependency notices', () => checkNotices(nativeURL, 'playground'))

const routes = [
  ['/reading', 'list', 200],
  ['/reading/books/2', 'book', 200],
  ['/reading/progress', 'progress', 200],
  ['/reading/no/such/page', 'notFound', 404],
]

test('native documents load only the matched route assets before hydration', async t => {
  const parent = routeAssets.shelf.modules
  assert.ok(parent.length)

  for (const [path, name, status] of routes) {
    await t.test(name, async t => {
      const page = await browser.newPage()
      t.after(() => page.close())
      const requests = []
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Network.enable')
      cdp.on('Network.requestWillBeSent', event => requests.push(event))

      const response = await page.goto(nativeURL + path)
      assert.equal(response.status(), status)
      await page.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__, null, { timeout: 8000 })

      const assets = routeAssets[name]
      const head = (await response.text()).split('</head>')[0]
      assert.ok(head.endsWith(initialLinks(assets)))
      assert.ok(assets.modules.some(file => !parent.includes(file)))
      for (const file of parent) assert.ok(assets.modules.includes(file), file)

      const expected = [...assets.modules, ...assets.styles]
      for (const file of expected) {
        const downloads = requests.filter(request => new URL(request.request.url).pathname === file)
        assert.equal(downloads.length, 1, file)
        const { type, url } = downloads[0].initiator
        assert.ok(type === 'parser' || url === 'about:client', file)
      }

      for (const request of requests) {
        const file = new URL(request.request.url).pathname
        if (/^\/__static\/.*\.(js|css)$/.test(file)) {
          assert.ok(expected.includes(file) || template.includes(`"${file}"`), file)
        }
      }
    })
  }
})

test('route styles apply before JavaScript runs', async t => {
  const page = await browser.newPage({ javaScriptEnabled: false })
  t.after(() => page.close())

  await page.goto(nativeURL + '/reading/books/2')
  const book = routeAssets.book
  for (const file of [...book.modules, ...book.styles]) {
    const response = await page.request.get(nativeURL + file)
    assert.equal(response.status(), 200, file)
  }
  assert.equal(await page.locator('article h1').evaluate(el => getComputedStyle(el).textWrapStyle), 'balance')

  await page.goto(nativeURL + '/reading')
  assert.ok(routeAssets.list.styles.length)
  assert.equal(await page.locator('.sprints').evaluate(el => getComputedStyle(el).paddingTop), '20px')
})

for (const { name, state } of cases) {
  test(`Vue hydration: ${name}`, async t => {
    const server = referenceServer(() => state)
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')

    const url = `http://127.0.0.1:${server.address().port}/${name}`
    const reference = await checkHydration(t, url, state)
    const native = await fetch(`${nativeURL}/${name}`)
    const document = (await native.text()).replace(initialLinks(routeAssets.list), '')
    assert.equal(document, reference, 'Go and Node must return the same markup and hydration data')
  })

  test(`Native SSR and hydration: ${name}`, async t => {
    await checkHydration(t, `${nativeURL}/${name}`, state)
  })
}

const checkHydration = async (t, url, input) => {
  const state = publicState(input)
  const page = await browser.newPage()
  t.after(() => page.close())
  const issues = []
  page.on('pageerror', error => issues.push(error.message))
  page.on('console', msg => {
    if (['warning', 'error'].includes(msg.type())) issues.push(msg.text())
  })

  // The parser finishes before the deferred client module executes.
  await page.addInitScript(() => {
    window.print = () => {
      window.printRequested = true
    }
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') {
        window.ssrNodes = [...document.querySelectorAll('#app *')]
      }
    })
  })
  const response = await page.goto(url)
  assert.equal(response.status(), 200)

  await page.waitForFunction(() => !!document.querySelector('#app').__vue_app__)
  const html = await render(state, new URL(url).pathname)
  const body = await response.text()

  assert.ok(body.includes(`<div id="app">${html}</div>`), 'The HTTP response must contain the exact Vue SSR output')
  assert.equal(await page.evaluate(() => window.injected), undefined)
  assert.deepEqual(await page.evaluate(() => JSON.parse(document.getElementById('state').textContent)), state)
  assert.ok(
    await page.evaluate(() => {
      const current = document.querySelectorAll('#app *')
      return (
        current.length > 0 &&
        current.length === window.ssrNodes.length &&
        window.ssrNodes.every((node, i) =>
          node.hasAttribute('data-print-fallback')
            ? node.disabled && !node.isConnected && current[i].textContent === node.textContent
            : node === current[i],
        )
      )
    }),
    'Only the client-only fallback may be replaced after hydration',
  )

  const titles = page.locator('li strong')
  const button = page.getByRole('button', { name: 'Unread only' })
  const card = page.locator('main#reading.card.reading-list')
  const heading = card.locator('h1')
  const accent = () => card.evaluate(el => el.style.getPropertyValue('--accent').trim())

  assert.equal(await heading.textContent(), 'Reading list')
  assert.equal(await accent(), '#25644f')
  assert.equal(await card.evaluate(el => el.style.getPropertyValue('--rule').trim()), '2px')
  assert.equal(await card.evaluate(el => el.classList.contains('empty')), !state.books.length)
  // The list is authored by App but styled by ReadingCard's :slotted rule.
  const list = card.locator('ul')
  assert.equal(await list.evaluate(el => getComputedStyle(el).borderTopWidth), '2px')
  assert.ok(await list.evaluate(el => el.getAttributeNames().some(name => /^data-v-\w+-s$/.test(name))))
  assert.deepEqual(
    await titles.allTextContents(),
    state.books.map(book => book.title),
  )
  assert.deepEqual(
    await card
      .locator('.rating')
      .allTextContents()
      .then(values => values.map(v => v.trim())),
    state.books.filter(book => book.rating != null).map(book => book.rating.toFixed(1) + ' / 5'),
  )
  assert.equal(await button.isDisabled(), state.books.length === 0)
  // Two independent useCounterStore calls share state. The public
  // snapshot contains only the count, never computed values or actions.
  assert.deepEqual(await page.locator('#pinia-state').evaluate(el => JSON.parse(el.textContent)), {
    counter: { count: 0 },
  })

  const log = page.getByRole('button', { name: 'Log 2 minutes' })
  const output = card.locator('.counter output')
  const progress = page.getByRole('progressbar', { name: 'Reading sprints completed' })

  assert.equal(await output.textContent(), '0 sprints · 0 min')
  assert.equal(await progress.getAttribute('value'), '0')
  await log.click()

  assert.equal(await output.textContent(), '1 sprint · 2 min')
  assert.equal(await progress.getAttribute('value'), '1')
  for (let i = 1; i < 5; i++) await log.click()

  assert.equal(await output.textContent(), '5 sprints · 10 min')
  assert.equal(await progress.getAttribute('value'), '5')
  assert.equal(await card.locator('.sprints span').textContent(), 'Goal reached')
  if (state.books.length) {
    await card.locator('summary').click()
    assert.ok(html.includes('data-print-fallback disabled'))
    assert.equal(await card.locator('[data-print-fallback]').count(), 0)

    const print = page.getByRole('button', { name: 'Print list' })
    assert.equal(await print.getAttribute('title'), 'Reading list')
    await print.click()
    assert.equal(await page.evaluate(() => window.printRequested), true)

    const title = page.getByLabel('List title')
    const format = page.getByLabel('List format')
    const authors = page.getByLabel('Show authors')

    assert.equal(await title.inputValue(), 'Reading list')
    assert.equal(await format.inputValue(), 'plain')
    assert.ok(await authors.isChecked())

    await title.fill('  My <books>  ')
    assert.equal(await heading.textContent(), 'My <books>')
    assert.equal(await print.getAttribute('title'), 'My <books>')

    await format.selectOption('numbered')
    const positions = card.locator('.position')
    const numbers = books => books.map((_, i) => i + 1 + '. ')
    assert.deepEqual(await positions.allTextContents(), numbers(state.books))

    const author = card.locator('small:not(.rating)').first()
    const original = await author.elementHandle()
    await authors.uncheck()
    assert.equal(await author.evaluate(el => getComputedStyle(el).display), 'none')

    await authors.check()
    assert.ok(await author.evaluate((el, old) => el === old, original))
    assert.equal(await author.evaluate(el => getComputedStyle(el).display), 'block')

    await button.click()
    const unread = state.books.filter(book => !book.read)

    assert.deepEqual(
      await titles.allTextContents(),
      unread.map(book => book.title),
    )
    assert.deepEqual(await positions.allTextContents(), numbers(unread))
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await heading.textContent(), 'Unread books')
    assert.equal(await accent(), '#214989')
    assert.equal(await card.evaluate(el => el.classList.contains('filtered')), true)

    await button.click()
    assert.equal(await heading.textContent(), 'My <books>')
    await format.selectOption('plain')

    assert.equal(await positions.count(), 0)
    assert.equal(await accent(), '#25644f')
    assert.equal(await card.evaluate(el => el.classList.contains('filtered')), false)
    assert.deepEqual(
      await titles.allTextContents(),
      state.books.map(book => book.title),
    )
  }

  assert.equal(await output.textContent(), '5 sprints · 10 min')
  assert.deepEqual(issues, [])
  return body
}

for (const mode of ['Vue', 'Go']) {
  test(`${mode} router deep links, history, escaped IDs and Pinia across pages`, async t => {
    let origin = nativeURL
    if (mode === 'Vue') {
      const server = referenceServer(shelf => cases.find(c => c.name === shelf)?.state)
      t.after(() => server.close())
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      origin = `http://127.0.0.1:${server.address().port}`
    }

    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    const issues = []
    page.on('pageerror', e => issues.push(e.message))
    const missing = '/reading/archive/a%2Fb/%3Cscript%3E'
    page.on('console', m => {
      if (m.location().url === origin + missing && m.text().includes('404')) return
      if (['warning', 'error'].includes(m.type())) issues.push(m.text())
    })
    await page.addInitScript(() =>
      document.addEventListener('readystatechange', () => {
        if (document.readyState === 'interactive') window.heading = document.querySelector('h1')
      }),
    )

    const direct = async (path, title, status = 200) => {
      const response = await page.goto(origin + path)
      assert.equal(response.status(), status)
      const fixture = cases.find(c => c.name === path.split('/')[1])
      const html = await render(publicState(fixture.state), path)
      assert.ok((await response.text()).includes(`<div id="app">${html}</div>`), path)

      await page.waitForFunction(() => !!document.querySelector('#app').__vue_app__)
      assert.equal(await page.locator('h1').textContent(), title)
      assert.ok(await page.evaluate(() => window.heading === document.querySelector('h1')))
    }

    await direct('/reading/progress/unread', 'Reading progress')
    assert.equal(await page.locator('.summary li').count(), 2)
    assert.equal(await page.locator('nav a').last().getAttribute('class'), 'router-link-active')

    await page.getByText('Show finished books').click()
    await page.waitForURL(origin + '/reading/progress')
    assert.equal(await page.locator('.summary li').count(), 1)

    await direct('/empty/progress', 'Reading progress')
    await direct('/escaping/books/a%22&%3Cb', cases.find(c => c.name === 'escaping').state.books[0].title)
    assert.equal(await page.evaluate(() => window.injected), undefined)

    await direct('/reading/books/9007199254740993', 'The Left Hand of Darkness')
    await page.evaluate(() => {
      window.libraryNav = document.querySelector('nav')
    })
    const listLink = page.getByRole('link', { name: 'Reading list' })

    assert.equal(await listLink.getAttribute('class'), 'router-link-active')
    assert.equal(await listLink.getAttribute('aria-current'), null)
    const sprints = page.locator('.counter output')
    await page.getByRole('button', { name: 'Log 2 minutes' }).click()
    await page.getByRole('link', { name: 'Progress' }).click()
    await page.waitForURL(origin + '/reading/progress')

    assert.equal(await page.locator('[aria-current="page"]').textContent(), 'Progress')
    assert.equal(await page.locator('h2').first().textContent(), '1 of 3 books finished')
    assert.equal(await sprints.textContent(), '1 sprint · 2 min')

    await page.getByText('Show unread books').click()
    await page.waitForURL(origin + '/reading/progress/unread')

    assert.equal(await page.locator('.summary li').count(), 2)
    assert.equal(await sprints.textContent(), '1 sprint · 2 min')
    await page.goBack()
    await page.waitForSelector('nav a[aria-current][href="/reading/progress"]')
    await page.getByRole('link', { name: 'Pride & Prejudice' }).click()
    await page.waitForURL(origin + '/reading/books/2')
    assert.equal(await page.locator('h1').textContent(), 'Pride & Prejudice')

    await page.goBack()
    await page.waitForSelector('nav a[aria-current][href="/reading/progress"]')
    await page.getByRole('link', { name: 'Reading list' }).click()
    await page.locator('li strong a').first().click()
    await page.waitForURL(origin + '/reading/books/9007199254740993')

    assert.equal(await sprints.textContent(), '1 sprint · 2 min')
    assert.ok(await page.evaluate(() => window.libraryNav === document.querySelector('nav')))
    await page.reload()
    assert.equal(await sprints.textContent(), '0 sprints · 0 min')

    await direct(missing, 'Page not found', 404)
    assert.equal(await page.locator('code').textContent(), '/reading/archive/a/b/<script>')
    await page.getByText('Return to the reading list').click()
    await page.waitForURL(origin + '/reading')

    assert.equal(await page.locator('h1').textContent(), 'Reading list')
    assert.deepEqual(issues, [])

    for (const path of ['/unknown', '/reading/', '/reading/Progress', '/reading/books', '/reading/books/missing']) {
      const response = await fetch(origin + path)
      assert.equal(response.status, 404, path)
      if (path.endsWith('missing')) assert.match(await response.text(), /Book not found/)
    }
  })
}

for (const mode of ['Vue', 'Go']) {
  test(`${mode} navigation middleware before data, on hydration and on reused pages`, async t => {
    let origin = nativeURL
    let loads = 0
    if (mode === 'Vue') {
      const server = referenceServer(shelf => {
        loads++
        return cases.find(c => c.name === shelf)?.state
      })
      t.after(() => server.close())
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      origin = `http://127.0.0.1:${server.address().port}`
    }

    for (const [path, status, location = null] of [
      ['/library', 302, '/reading'],
      ['/reading/progress/typo', 302, '/reading/progress'],
      ['/a%2Fb/progress/old', 302, '/a%2Fb/progress'],
      ['/reading/progress?requireGoal=1', 404],
      ['/missing/progress?requireGoal=%31&requireGoal=0', 404],
    ]) {
      const response = await fetch(origin + path, { redirect: 'manual' })
      assert.equal(response.status, status, path)
      assert.equal(response.headers.get('location'), location)
      assert.doesNotMatch(await response.text(), /pinia-state|id="app"/)
    }

    assert.equal(loads, 0)
    const page = await browser.newPage()
    t.after(() => page.close())
    page.setDefaultTimeout(5000)
    const issues = []
    page.on('pageerror', e => issues.push(e.message))
    page.on('console', m => {
      if (['warning', 'error'].includes(m.type())) issues.push(m.text())
    })
    await page.goto(origin + '/reading/progress/unread')
    await page.waitForFunction(() => !!document.querySelector('#app').__vue_app__)
    const push = target =>
      page.evaluate(async path => {
        const router = document.querySelector('#app').__vue_app__.config.globalProperties.$router
        const failure = await router.push(path)
        return [!!failure, router.currentRoute.value.fullPath]
      }, target)

    assert.deepEqual(await push('/reading/progress/typo'), [false, '/reading/progress'])
    assert.deepEqual(await push('/reading/progress?requireGoal=1'), [true, '/reading/progress'])
    assert.deepEqual(await push('/empty'), [true, '/reading/progress'])
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Log 2 minutes' }).click()

    assert.deepEqual(await push('/reading/progress?requireGoal=1'), [false, '/reading/progress?requireGoal=1'])
    assert.equal((await fetch(origin + '/reading/progress?requireGoal=1')).status, 404)

    await page.getByRole('link', { name: 'Reading list' }).click()
    await page.locator('summary').click()
    await page.getByLabel('List title').fill('Keep this edit')
    page.once('dialog', dialog => dialog.dismiss())
    assert.deepEqual(await push('/reading/progress'), [true, '/reading'])

    page.once('dialog', dialog => dialog.accept())
    assert.deepEqual(await push('/reading/progress'), [false, '/reading/progress'])

    // Change the URL after the server approves it, before the client starts.
    // Hydration must independently evaluate middleware with the restored store.
    await page.addInitScript(() => history.replaceState(null, '', '/reading/progress?requireGoal=1'))
    const response = await page.goto(origin + '/reading/progress')

    assert.equal(response.status(), 200)
    assert.match(await response.text(), /Reading progress/)
    await page.getByText('Navigation blocked.').waitFor()
    assert.deepEqual(issues, [])
  })
}
