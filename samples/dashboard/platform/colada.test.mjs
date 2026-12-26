import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { defineApp } from '@go-ssr/platform-vue'
import { colada } from '@go-ssr/platform-vue/colada'
import { renderPage } from '@go-ssr/platform-vue/server'
import { Routine, runCacheOperation } from '@go-ssr/runtime/async'
import { useQueryCache, useQuery } from '@pinia/colada'
import { createPinia } from 'pinia'
import { h } from 'vue'

const key = ['example', '</script>&\u2028']
test('Colada restores relative ages before navigation, isolates requests and hydrates once', async () => {
  let calls = 0
  const options = { key, staleTime: 60000, query: async () => ++calls }
  const root = {
    setup() {
      const { data } = useQuery(options)
      return () => h('p', String(data.value))
    },
  }
  const app = defineApp({ root, routes: [{ path: '/', component: root }], middleware: {}, colada })
  const page = async (value, ageMs) => {
    const nav = await app.navigate('/', { queries: [{ key, data: value, ageMs }] })
    const cache = useQueryCache(nav.pinia)
    const state = await cache.refresh(cache.ensure(options))
    const rendered = await renderPage(nav)
    assert.deepEqual(rendered.stores, {})
    assert.equal(rendered.html, '<p>' + String(state.data) + '</p>')
    assert.equal(rendered.queries.length, 1)
    const scripts = rendered.stateScripts()
    assert.ok(scripts.includes('id="colada-state"'))
    assert.ok(!scripts.includes('_pc_query') && !scripts.includes(key[1]))
    return state.data
  }
  assert.deepEqual(await Promise.all([page(false, 10), page(null, 0)]), [false, null])
  assert.equal(calls, 0)
  assert.equal(await page(0, 60000), 1)
  assert.equal(calls, 1)
})

const pendingQuery = () => {
  const pinia = createPinia()
  colada(pinia)
  const cache = useQueryCache(pinia)
  const requests = []
  const entry = cache.ensure({
    key: ['shared'],
    query({ signal }) {
      // Settle manually so cancellation can be checked before the transport responds.
      const { promise, resolve, reject } = Promise.withResolvers()
      requests.push({ signal, resolve, reject })
      return promise
    },
  })

  return { cache, entry, requests }
}

// An owned operation must finish before the guard reports cancellation.
const expectPendingGuard = async guard => {
  const pending = Symbol('pending')
  assert.equal(await Promise.race([guard, setImmediate(pending)]), pending)
}

test('a canceled guard stops waiting without aborting a fetch it joined', async () => {
  const { cache, entry, requests } = pendingQuery()
  const component = cache.fetch(entry)
  const ctx = Routine.createContext()

  const guard = runCacheOperation(ctx, cache, 'refresh', entry)
  ctx.cancel()

  assert.equal(requests.length, 1)
  assert.equal(requests[0].signal.aborted, false)
  await assert.rejects(Promise.race([guard, setImmediate()]), { name: 'AbortError' })
  requests[0].resolve('component')
  assert.equal((await component).data, 'component')
  assert.equal(cache.getQueryData(entry.key), 'component')
})

test('a canceled guard leaves a newer fetch for the same key running', async () => {
  const { cache, entry, requests } = pendingQuery()
  const ctx = Routine.createContext()
  const guard = runCacheOperation(ctx, cache, 'refresh', entry)

  const component = cache.fetch(entry)
  ctx.cancel()

  assert.equal(requests[0].signal.aborted, true)
  assert.equal(requests[1].signal.aborted, false)
  await expectPendingGuard(guard)
  requests[0].resolve('late')
  await assert.rejects(guard, { name: 'AbortError' })
  requests[1].resolve('new')
  assert.equal((await component).data, 'new')
  assert.equal(cache.getQueryData(entry.key), 'new')
})

for (const method of ['refresh', 'fetch']) {
  test(`canceling a guard aborts and waits for its own pending ${method}`, async () => {
    const { cache, entry, requests } = pendingQuery()
    const ctx = Routine.createContext()
    const guard = runCacheOperation(ctx, cache, method, entry)

    ctx.cancel()

    assert.equal(requests[0].signal.aborted, true)
    await expectPendingGuard(guard)
    if (method === 'refresh') requests[0].resolve('late')
    else requests[0].reject(new Error('late failure'))
    await assert.rejects(guard, { name: 'AbortError' })
    assert.equal(cache.getQueryData(entry.key), undefined)
  })
}
