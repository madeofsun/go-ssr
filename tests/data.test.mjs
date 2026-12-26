import assert from 'node:assert/strict'
import test from 'node:test'
import { defineQuery } from '@go-ssr/runtime/data'

test('browser query encodes values and forwards cancellation without caching responses', async t => {
  const load = defineQuery('/api/view')
  const { signal } = new AbortController()
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/view?q=a+%26+b')
    assert.equal(options.signal, signal)
    assert.equal(options.mode, 'same-origin')
    assert.equal(options.redirect, 'error')
    assert.equal(options.cache, 'no-store')
    return Response.json({ version: ++calls })
  })

  assert.deepEqual(await load({ q: 'a & b' }, signal), { version: 1 })
  assert.deepEqual(await load({ q: 'a & b' }, signal), { version: 2 })
})

test('browser query rejects invalid paths and unexpected response bodies', async t => {
  for (const path of ['https://example.com', '/api/../view', '/api/view?x=1']) {
    assert.throws(() => defineQuery(path), /local/)
  }

  const load = defineQuery('/api/view')
  const responses = [
    new Response('private response', { status: 503 }),
    new Response('{}'),
    Response.json({}, { status: 201 }),
    Response.json({ text: '界'.repeat(700000) }),
    Response.json([]),
    Response.json(null),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift())

  await assert.rejects(load({}), /^Error: Query failed with HTTP 503$/)
  await assert.rejects(load({}), /Expected JSON response/)
  await assert.rejects(load({}), /HTTP 201/)
  await assert.rejects(load({}), /JSON response too large/)
  await assert.rejects(load({}), /Expected a JSON record/)
  await assert.rejects(load({}), /Expected a JSON record/)
})
