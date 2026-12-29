import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createMemoryHistory, createRouter, isNavigationFailure, NavigationFailureType } from 'vue-router'
import { navigationLoaders } from '../dist/navigation.js'

const component = { render() {} }
const loader = async () => {}
const seed = (name, dependencies) => ({ name, dependencies })
const result = (names, data) =>
  Response.json({
    loaders: names.map(name =>
      seed(
        name,
        name === 'shop'
          ? { params: { keys: ['shop'] } }
          : {
              params: { keys: ['id'] },
              query: { keys: data === 'dynamic' ? ['currency', 'coupon'] : ['currency'] },
            },
      ),
    ),
    queries: names.map(name => ({ key: [name], ageMs: 0, data })),
  })

const call = (path, options) => ({
  path,
  names: JSON.parse(options.headers['X-Go-SSR-Loaders']),
  signal: options.signal,
})

const routerWithProducts = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        name: 'shop',
        path: '/shop/:shop',
        component,
        meta: { loader },
        children: [{ name: 'product', path: 'product/:id', component, meta: { loader } }],
      },
    ],
  })

test('loader selection reuses hydration, narrows route changes and replaces dynamic dependencies', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    const request = call(path, options)
    calls.push(request)
    return result(request.names, path.includes('currency=dynamic') ? 'dynamic' : 'regular')
  })
  const router = routerWithProducts()
  const publications = []
  const api = navigationLoaders(
    router,
    '/navigation',
    [
      seed('shop', { params: { keys: ['shop'] } }),
      seed('product', { params: { keys: ['id'] }, query: { keys: ['currency'] } }),
    ],
    data => publications.push(data),
  )

  await router.push('/shop/a/product/1?tab=overview')
  await router.push('/shop/a/product/1?tab=images')
  assert.deepEqual(calls, [])

  await router.push('/shop/a/product/1?currency=dynamic&tab=images')
  await router.push('/shop/a/product/1?currency=dynamic&coupon=one')
  await router.push('/shop/b/product/2?currency=USD&coupon=one')
  await router.push('/shop/b/product/2?currency=USD&coupon=two')
  await api.refresh('shop')
  await api.refresh()

  assert.deepEqual(
    calls.map(c => c.names),
    [['product'], ['product'], ['shop', 'product'], ['shop'], ['shop', 'product']],
  )
  assert.deepEqual(
    calls.map(c => c.path),
    [
      '/navigation/shop/a/product/1?currency=dynamic&tab=images',
      '/navigation/shop/a/product/1?currency=dynamic&coupon=one',
      '/navigation/shop/b/product/2?currency=USD&coupon=one',
      '/navigation/shop/b/product/2?currency=USD&coupon=two',
      '/navigation/shop/b/product/2?currency=USD&coupon=two',
    ],
  )
  assert.equal(publications.length, 5)
})

test('route imports and reads overlap while only successful navigation publishes', async t => {
  const chunk = Promise.withResolvers()
  const importing = Promise.withResolvers()
  const reading = Promise.withResolvers()
  const stale = Promise.withResolvers()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { name: 'home', path: '/', component },
      {
        name: 'slow',
        path: '/slow',
        component: () => {
          importing.resolve()
          return chunk.promise
        },
        meta: { loader },
      },
      { name: 'redirect', path: '/redirect', component, meta: { loader } },
      { name: 'latest', path: '/latest', component, meta: { loader } },
      { name: 'blocked', path: '/blocked', component, meta: { loader } },
    ],
  })
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    const request = call(path, options)
    if (path === '/navigation/slow') {
      reading.resolve(request)
      return stale.promise
    }
    if (path === '/navigation/redirect') return Response.json({ redirect: '/latest' })
    return result(request.names, path)
  })
  const publications = []
  navigationLoaders(router, '/navigation', undefined, data => publications.push(data))
  router.beforeResolve(to => (to.name === 'blocked' ? false : undefined))

  await router.push('/')
  const old = router.push('/slow')
  const [request] = await Promise.all([reading.promise, importing.promise])
  chunk.resolve(component)
  await router.push('/redirect')
  assert.equal(router.currentRoute.value.name, 'latest')
  assert.equal(request.signal.aborted, true)
  stale.resolve(result(request.names, 'late value'))
  assert.equal(isNavigationFailure(await old, NavigationFailureType.cancelled), true)
  assert.equal(isNavigationFailure(await router.push('/blocked'), NavigationFailureType.aborted), true)
  assert.deepEqual(publications, [[{ key: ['latest'], data: '/navigation/latest', ageMs: 0 }]])
})

for (const intent of ['middleware', 'leave', 'duplicate', 'replace', 'back']) {
  for (const outcome of ['redirect', 'error', 'data']) {
    test(`late loader ${outcome} cannot override a newer navigation (${intent})`, async t => {
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/', name: 'home', component, meta: { loader } },
          { path: '/slow', name: 'slow', component, meta: { loader } },
          { path: '/new', component },
          { path: '/stale', component },
        ],
      })
      const pending = Promise.withResolvers()
      const started = Promise.withResolvers()
      const entered = Promise.withResolvers()
      const decision = Promise.withResolvers()
      const errors = []
      const publications = []
      let refreshes = 0
      router.onError(error => errors.push(error))
      t.mock.method(globalThis, 'fetch', (path, { signal }) => {
        if (path === '/navigation/') {
          refreshes++
          return Promise.resolve(result(['home'], 'refreshed'))
        }
        assert.equal(path, '/navigation/slow')
        started.resolve(signal)
        return pending.promise
      })
      const guard = async to => {
        if (to.path !== '/new') return
        entered.resolve()
        return decision.promise
      }
      if (intent === 'back') await router.push('/new')
      const api = navigationLoaders(
        router,
        '/navigation',
        [seed('home', {})],
        data => publications.push(data),
        intent === 'middleware' ? guard : undefined,
      )

      await router.push('/')
      if (intent !== 'middleware') router.currentRoute.value.matched[0].leaveGuards.add(guard)
      const old = router.push('/slow')
      const signal = await started.promise
      // Let the old beforeResolve guard reach the pending response.
      await setImmediate()
      const latest = Promise.withResolvers()
      let navigating
      router.afterEach((to, _, failure) => {
        if (to.path === '/new' || to.path === '/') latest.resolve(failure)
      })
      if (intent === 'duplicate') {
        const failure = await router.push('/')
        assert.equal(isNavigationFailure(failure, NavigationFailureType.duplicated), true)
      } else {
        if (intent === 'back') router.back()
        else if (intent === 'replace') navigating = router.replace('/new')
        else navigating = router.push('/new')
        await entered.promise
      }
      assert.equal(signal.aborted, true)

      if (outcome === 'error') pending.reject(new Error('stale failure'))
      else if (outcome === 'redirect') pending.resolve(Response.json({ redirect: '/stale' }))
      else pending.resolve(result(['slow'], 'stale value'))

      assert.equal(isNavigationFailure(await old, NavigationFailureType.cancelled), true)
      // The cancelled attempt must not unlock refresh during the next guard.
      if (intent !== 'duplicate') await api.refresh()

      const blocked = outcome === 'error'
      decision.resolve(blocked ? false : undefined)
      await latest.promise
      await navigating
      assert.equal(router.currentRoute.value.path, blocked || intent === 'duplicate' ? '/' : '/new')
      assert.deepEqual(errors, [])
      assert.deepEqual(publications, [])
      assert.equal(refreshes, 0)
      if (blocked || intent === 'duplicate') {
        await api.refresh()
        assert.equal(refreshes, 1)
      }
    })
  }
}

for (const destination of ['/', '/blocked']) {
  test(`refresh recovers after a queued guard is superseded by ${destination}`, async t => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'home', component, meta: { loader } },
        { path: '/slow', name: 'slow', component, meta: { loader } },
        { path: '/blocked', component },
      ],
    })
    const requests = []
    t.mock.method(globalThis, 'fetch', async (path, options) => {
      requests.push(path)
      return result(call(path, options).names, 'refreshed')
    })
    const api = navigationLoaders(router, '/navigation', [seed('home', {})], () => {})
    await router.push('/')
    const decision = Promise.withResolvers()

    const old = router.push('/slow')
    // Supersede after the router checks cancellation but before beforeEach runs.
    await Promise.resolve()
    router.currentRoute.value.matched[0].leaveGuards.add(() => decision.promise)
    const newer = router.push(destination)
    assert.equal(isNavigationFailure(await old, NavigationFailureType.cancelled), true)
    if (destination === '/blocked') {
      await api.refresh()
      assert.ok(!requests.includes('/navigation/'))
      decision.resolve(false)
    }

    await newer
    await api.refresh()
    assert.equal(requests.at(-1), '/navigation/')
  })
}

test('a cancelled push cannot unlock refresh during Back to the same destination', async t => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component, meta: { loader } },
      { path: '/slow', name: 'slow', component, meta: { loader } },
    ],
  })
  await router.push('/slow')
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const entered = Promise.withResolvers()
  const decision = Promise.withResolvers()
  const fetch = t.mock.method(globalThis, 'fetch', async path => {
    if (path === '/navigation/') return result(['home'], 'refreshed')
    started.resolve()
    return pending.promise
  })
  const api = navigationLoaders(router, '/navigation', [seed('home', {})], () => {})
  await router.push('/')
  const old = router.push('/slow')
  await started.promise
  await setImmediate()
  router.currentRoute.value.matched[0].leaveGuards.add(() => {
    entered.resolve()
    return decision.promise
  })
  router.back()
  await entered.promise
  pending.resolve(result(['slow'], 'stale'))
  assert.equal(isNavigationFailure(await old, NavigationFailureType.cancelled), true)
  await api.refresh()
  assert.equal(fetch.mock.callCount(), 1)

  const finished = Promise.withResolvers()
  router.afterEach(() => finished.resolve())
  decision.resolve(false)
  await finished.promise
  await api.refresh()
  assert.equal(fetch.mock.callCount(), 2)
})

test('a late middleware error cannot override a duplicate navigation', async t => {
  const router = routerWithProducts()
  const entered = Promise.withResolvers()
  const decision = Promise.withResolvers()
  const errors = []
  router.onError(error => errors.push(error))
  const fetch = t.mock.method(globalThis, 'fetch', async () => result(['shop'], 'refreshed'))
  const api = navigationLoaders(
    router,
    '/navigation',
    [seed('shop', {})],
    () => {},
    async to => {
      if (to.path !== '/shop/b') return
      entered.resolve()
      return decision.promise
    },
  )

  await router.push('/shop/a')
  const old = router.push('/shop/b')
  await entered.promise
  await router.push('/shop/a')
  await api.refresh()
  decision.reject(new Error('stale middleware failure'))

  assert.equal(isNavigationFailure(await old, NavigationFailureType.cancelled), true)
  assert.deepEqual(errors, [])
  assert.equal(fetch.mock.callCount(), 1)
})

for (const source of ['middleware', 'loader']) {
  test(`a ${source} redirect to the active route leaves both refresh methods available`, async t => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'home', component, meta: { loader } },
        { path: '/new', name: 'new', component, meta: { loader } },
      ],
    })
    const requests = []
    t.mock.method(globalThis, 'fetch', async (path, options) => {
      if (path === '/navigation/new') return Response.json({ redirect: '/' })
      const request = call(path, options)
      requests.push(request.names)
      return result(request.names, 'updated')
    })
    const api = navigationLoaders(
      router,
      '/navigation',
      [seed('home', {})],
      () => {},
      async to => (source === 'middleware' && to.path === '/new' ? '/' : undefined),
    )

    await router.push('/')
    const failure = await router.push('/new')
    assert.equal(isNavigationFailure(failure, NavigationFailureType.duplicated), true)
    await api.refresh('home')
    await api.refresh()

    assert.deepEqual(requests, [['home'], ['home']])
  })
}

test('pending edits affect only the overlapping read, in acknowledgement order', async t => {
  const router = routerWithProducts()
  const publications = []
  const api = navigationLoaders(router, '/navigation', [], entries => publications.push(entries[0].data))
  t.mock.method(globalThis, 'fetch', async () => result(['shop'], 'snapshot'))

  await router.push('/shop/a')
  const refresh = api.refresh()
  api.updatePending(query => {
    query.data += ' first'
  })
  api.updatePending(query => {
    query.data += ' second'
  })
  await refresh

  const obsolete = api.refresh()
  api.updatePending(query => {
    query.data = 'obsolete'
  })
  await router.push('/shop/b')
  await obsolete
  await api.refresh()

  assert.deepEqual(publications, ['snapshot', 'snapshot first second', 'snapshot', 'snapshot'])
})
