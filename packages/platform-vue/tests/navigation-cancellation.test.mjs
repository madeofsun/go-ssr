import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, isNavigationFailure } from 'vue-router'
import { DataLoaderPlugin, reroute } from 'vue-router/experimental'
import { defineColadaLoader } from 'vue-router/experimental/pinia-colada'
import { colada } from '../dist/colada.js'
import { navigationLoaders } from '../dist/navigation.js'

const component = { render() {} }

for (const intent of ['duplicate', 'push', 'replace', 'back', 'forward']) {
  for (const outcome of ['Go', 'redirect', 'error', 'data']) {
    test(`superseded ${outcome} loader cannot take over a ${intent} navigation`, async t => {
      const started = Promise.withResolvers()
      const release = Promise.withResolvers()
      const entered = Promise.withResolvers()
      const leave = Promise.withResolvers()
      const done = Promise.withResolvers()
      const errors = []
      const server = outcome === 'Go'
      let calls = 0

      const useSlow = defineColadaLoader(
        () => ({
          key: ['slow'],
          async query({ signal }) {
            calls++
            started.resolve(signal)
            await release.promise
            if (outcome === 'redirect') reroute('/stale')
            if (outcome === 'error') throw Error('late error')
            return 'stale'
          },
        }),
        { server },
      )
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/', component },
          { path: '/slow', name: 'slow', component, meta: { loaders: [useSlow] } },
          { path: '/next', component },
          { path: '/stale', component },
        ],
      })
      const pinia = createPinia()
      const queries = colada(pinia)
      navigationLoaders(router, '/__data', [], queries.merge, undefined, undefined, queries.stage)
      const app = createSSRApp({}).use(pinia)
      queries.install(app)
      app.use(DataLoaderPlugin, { router })
      router.onError(error => errors.push(error))
      t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
        started.resolve(signal)
        await release.promise
        return Response.json({
          loaders: [{ name: 'slow', dependencies: {} }],
          queries: [{ key: ['slow'], data: 'old', ageMs: 0 }],
        })
      })
      if (intent === 'back') await router.push('/next')
      await router.push('/')
      if (intent === 'forward') {
        await router.push('/next')
        const ready = Promise.withResolvers()
        const remove = router.afterEach(() => ready.resolve())
        router.back()
        await ready.promise
        remove()
      }
      router.currentRoute.value.matched[0].leaveGuards.add(async to => {
        if (to.path !== '/next') return
        entered.resolve()
        return leave.promise
      })
      router.afterEach(to => {
        if (to.path === '/next') done.resolve()
      })

      const old = router.push('/slow')
      const signal = await started.promise
      await setImmediate()
      if (intent === 'duplicate') {
        await router.push('/')
      } else {
        if (intent === 'back' || intent === 'forward') router[intent]()
        else void router[intent]('/next')
        await entered.promise
      }

      release.resolve()
      assert.equal(signal.aborted, true)
      assert.ok(isNavigationFailure(await old))
      leave.resolve()
      if (intent !== 'duplicate') await done.promise
      await setImmediate()

      assert.equal(calls, server ? 0 : 1)
      assert.deepEqual(errors, [])
      assert.deepEqual(queries.snapshot(), [])
      assert.equal(router.currentRoute.value.path, intent === 'duplicate' ? '/' : '/next')
    })
  }
}
