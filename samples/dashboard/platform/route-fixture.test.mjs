import assert from 'node:assert/strict'
import test from 'node:test'
import { routeFixture } from './route-fixture.mjs'

test('the large route fixture scales every table and keeps positions and transactions linked', () => {
  const demo = routeFixture(1)
  const large = routeFixture(20)
  const symbols = new Set(large.positions.map(position => position.symbol))

  assert.equal(large.balance, demo.balance)
  assert.equal(symbols.size, demo.positions.length * 20)
  assert.equal(large.trades.length, demo.trades.length * 20)
  assert.equal(new Set(large.trades.map(trade => trade.id)).size, large.trades.length)
  assert.ok(large.trades.every(trade => symbols.has(trade.symbol)))
  assert.deepEqual(
    large.assets.map(asset => asset.symbol),
    [...symbols],
  )
})
