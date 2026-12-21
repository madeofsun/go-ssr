import assert from 'node:assert/strict'
import test from 'node:test'
import { Routine } from '../packages/runtime/async.mjs'

// Exercise the runtime calling convention. The compiler supplies both
// context arguments and limits shared source to the read-only view.
test('parallel joins siblings before reporting even a falsy first failure', async () => {
  const parent = Routine.createContext()
  const release = Promise.withResolvers()
  let sibling, cleaned = false, settled = false
  const group = Routine.parallel(parent, {
    first: async () => { throw undefined },
    second: async child => {
      sibling = child
      await release.promise // deliberately ignore cancellation
      cleaned = true
      throw new Error('later failure')
    },
  }).finally(() => { settled = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sibling.cancelled, true)
  assert.equal(parent.cancelled, false)
  assert.equal(settled, false)
  release.resolve()
  await assert.rejects(group, error => error === undefined)
  assert.equal(cleaned, true)
})

test('successful groups close their own scope and preserve key order', async () => {
  const root = Routine.createContext()
  const release = Promise.withResolvers()
  let scope
  const result = await Routine.parallel(root, {
    z: async child => { scope = child; await release.promise; return 0 },
    a: async () => { release.resolve(); return false },
  })
  assert.deepEqual(Object.keys(result), ['z', 'a'])
  assert.deepEqual(result, { z: 0, a: false })
  assert.equal(scope.cancelled, true)
  assert.equal(root.cancelled, false)
})

test('parent cancellation stops parallel work even if a callback recovers', async () => {
  const root = Routine.createContext()
  await assert.rejects(Routine.parallel(root, {
    recover: async child => {
      root.cancel()
      assert.equal(child.cancelled, true)
      return 'fallback'
    },
  }), { name: 'AbortError' })
  let started = false
  await assert.rejects(Routine.parallel(root, {
    late: async () => { started = true },
  }), { name: 'AbortError' })
  assert.equal(started, false)
  await assert.rejects(Routine.parallel({}), /compiled shared loader/)
})
