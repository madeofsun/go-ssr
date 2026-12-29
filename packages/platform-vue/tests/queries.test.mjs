import assert from 'node:assert/strict'
import test from 'node:test'
import { createSSRApp, h, Suspense } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createPinia } from 'pinia'
import { useQuery } from '@pinia/colada'
import { bindLoader, runQueryLoader } from '@go-ssr/runtime/async'
import { colada, useSuspenseQuery } from '../dist/colada.js'

for (const status of ['success', 'error']) {
  test(`SSR shares one ${status} result between regular and Suspense queries`, async () => {
    const pending = Promise.withResolvers()
    const started = Promise.withResolvers()
    let calls = 0
    const load = bindLoader(async () => {
      calls++
      started.resolve()
      return pending.promise
    })
    const options = {
      key: ['shared'],
      query: ({ signal }) => runQueryLoader(signal, load),
      staleTime: 0,
      ssrCatchError: true,
    }
    const read =
      ({ data, error }) =>
      () =>
        h('p', error.value?.message ?? String(data.value))
    const Reactive = { setup: () => read(useQuery(options)) }
    const Async = { setup: async () => read(await useSuspenseQuery(() => options)) }
    const pinia = createPinia()
    const queries = colada(pinia)
    const app = createSSRApp({
      render: () => h('main', [h(Reactive), h(Suspense, null, { default: () => h(Async) })]),
    }).use(pinia)
    queries.install(app)

    const rendering = renderToString(app)
    await started.promise
    if (status === 'success') pending.resolve(false)
    else pending.reject(new Error('private loader error'))

    const value = status === 'success' ? 'false' : 'Query failed'
    assert.equal(await rendering, `<main><p>${value}</p><p>${value}</p></main>`)
    assert.equal(calls, 1)
    const [snapshot] = JSON.parse(JSON.stringify(queries.snapshot()))
    assert.deepEqual(snapshot, {
      key: ['shared'],
      ageMs: snapshot.ageMs,
      ...(status === 'success' ? { data: false } : { error: true }),
    })
  })
}

test('browser credentials apply only to the selected declaration at the same path', async t => {
  const { allowSameOriginCredentials, defineQuery } = await import('@go-ssr/runtime/data')
  const personal = defineQuery('/api/summary')
  const publicQuery = defineQuery('/api/summary')
  assert.throws(() => allowSameOriginCredentials(personal), /require a browser/)

  globalThis.window = {}
  t.after(() => {
    delete globalThis.window
  })
  const requests = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    requests.push([options.credentials, options.headers['X-Profile'], options.mode, options.redirect])
    return Response.json({})
  })

  allowSameOriginCredentials(personal, { 'X-Profile': 'current' })
  await personal({})
  await publicQuery({})

  assert.deepEqual(requests, [
    ['same-origin', 'current', 'same-origin', 'error'],
    ['omit', undefined, 'same-origin', 'error'],
  ])
})
