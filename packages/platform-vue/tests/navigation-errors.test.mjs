import assert from 'node:assert/strict'
import test from 'node:test'
import { publicError } from '@go-ssr/runtime/errors'
import { createMemoryHistory, createRouter } from 'vue-router'
import { navigationLoaders } from '../dist/navigation.js'

test('navigation preserves public errors and hides other response bodies', async t => {
  const cases = [
    [403, 'Access denied'],
    [404, 'Not Found'],
    [504, 'Gateway Timeout'],
  ]
  const responses = cases.map(([status, statusMessage]) =>
    Response.json({ error: { statusCode: status, statusMessage } }, { status }),
  )
  responses.push(
    new Response('private response', { status: 403 }),
    Response.json({ error: { statusCode: 404, statusMessage: 'private' } }, { status: 403 }),
    new Response('invalid JSON', { status: 403, headers: { 'Content-Type': 'application/json' } }),
  )
  t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ name: 'home', path: '/', component: { render() {} }, meta: { loader: async () => {} } }],
  })
  navigationLoaders(router, '/navigation', undefined, () => assert.fail('published a failed response'))
  const failures = []
  router.onError(error => failures.push(publicError(error)))

  while (responses.length) await assert.rejects(router.push('/'))

  assert.deepEqual(
    failures.slice(0, cases.length),
    cases.map(([statusCode, statusMessage]) => ({ statusCode, statusMessage })),
  )
  assert.deepEqual(failures.slice(cases.length), Array(3).fill({ statusCode: 403, statusMessage: 'Forbidden' }))
})
