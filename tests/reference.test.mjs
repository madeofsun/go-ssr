import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { publicState, render } from '../samples/playground/dist/server/entry-server.js'
import { referenceServer } from '../samples/playground/platform/server.mjs'
import { once } from 'node:events'
import { cases } from './cases.mjs'

for (const { name, state, expected } of cases) {
  test(`Vue SSR bytes: ${name}`, async () => {
    assert.equal(await render(publicState(state), '/' + name), readFileSync(expected, 'utf8'))
  })
}

test('the reference preview normalizes arrays and sends only public fields', async t => {
  assert.deepEqual(publicState({}), { books: [] })
  assert.throws(() => publicState({ books: null }), /array/)
  assert.deepEqual(publicState({ books: [{ author: null, rating: null }] }), {
    books: [{ id: '', title: '', read: false }],
  })

  const book = { id: '1', title: 'Title', read: false, rating: 0, author: '' }
  const server = referenceServer(() => ({ private: 'private-marker', books: [{ ...book, secret: 'private-marker' }] }))
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const response = await fetch(`http://127.0.0.1:${server.address().port}/`)
  assert.equal(response.status, 200)

  const html = await response.text()
  assert.doesNotMatch(html, /private-marker/)
  assert.deepEqual(JSON.parse(html.match(/id="state">([^<]+)</)[1]), { books: [book] })
})

test('production builds isolate the browser widget and the server renderer', () => {
  const assets = new URL('../samples/playground/dist/client/__static/', import.meta.url)
  const client = readdirSync(assets)
    .filter(name => name.endsWith('.js'))
    .map(name => readFileSync(new URL(name, assets), 'utf8'))
    .join('\n')
  const server = readFileSync(new URL('../samples/playground/dist/server/entry-server.js', import.meta.url), 'utf8')

  assert.match(client, /window\.print/)
  assert.doesNotMatch(client, /vue\/server-renderer/)
  assert.match(server, /vue\/server-renderer/)
  assert.doesNotMatch(server, /window\.print|PrintList\.vue/)
  assert.doesNotMatch(server, /increment\$|emit\$|logSprint\$/)
})
