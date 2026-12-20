import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { render } from '../apps/playground/dist/server/entry-server.js'
import { cases } from './cases.mjs'

for (const { name, state, expected } of cases) {
  test(`Vue SSR bytes: ${name}`, async () => {
    assert.equal(await render(state), readFileSync(expected, 'utf8'))
  })
}
