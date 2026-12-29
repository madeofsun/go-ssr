import assert from 'node:assert/strict'
import test from 'node:test'
import { createError, publicError } from '@go-ssr/runtime/errors'
import { createMemoryHistory, createRouter } from 'vue-router'
import { navigationLoaders } from '../dist/navigation.js'

test('navigation preserves public errors and hides other response bodies', async t => {
  const cases = [
    [403, 'Access denied'],
    [404, 'Not Found'],
    [504, 'Gateway Timeout'],
  ]
  const responses = cases.map(([status, message]) => Response.json({ error: { status: status, message } }, { status }))
  responses.push(
    new Response('private response', { status: 403 }),
    Response.json({ error: { status: 404, message: 'private' } }, { status: 403 }),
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
    cases.map(([status, message]) => ({ status, message })),
  )
  assert.deepEqual(failures.slice(cases.length), Array(3).fill({ status: 403, message: 'Forbidden' }))
})

test('server rendering joins public messages and browser rendering preserves the original cause', t => {
  const cause = createError({ status: 403, message: 'Read only', cause: new Error('private upstream error') })
  const error = createError({ status: 403, statusText: 'Forbidden', message: 'Edit denied', cause })

  assert.deepEqual(publicError(error), { status: 403, statusText: 'Forbidden', message: 'Edit denied: Read only' })
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (previous) {
      Object.defineProperty(globalThis, 'window', previous)
    } else {
      delete globalThis.window
    }
  })
  Object.defineProperty(globalThis, 'window', { value: {}, configurable: true })
  const client = publicError(error)
  assert.equal(client.message, 'Edit denied')
  assert.equal(client.cause, cause)
  assert.equal(client.cause.cause, cause.cause)
})
