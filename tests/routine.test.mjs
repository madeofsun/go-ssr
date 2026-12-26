import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import test from 'node:test'
import { bindQuery, Routine } from '@go-ssr/runtime/async'

// Exercise the runtime calling convention. The compiler supplies both
// context arguments and limits shared source to the read-only view.
test('parallel joins siblings and hides even a falsy first failure', async () => {
  const parent = Routine.createContext()
  const release = Promise.withResolvers()
  let sibling
  let cleaned = false
  let settled = false
  const group = Routine.parallel(parent, {
    first: async () => {
      throw undefined
    },
    second: async child => {
      sibling = child
      await release.promise // deliberately ignore cancellation
      cleaned = true
      throw new Error('later failure')
    },
  }).finally(() => {
    settled = true
  })
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(sibling.cancelled, true)
  assert.equal(parent.cancelled, false)
  assert.equal(settled, false)

  release.resolve()
  await assert.rejects(group, Routine.isParallelError)
  assert.equal(cleaned, true)
})

test('parent cancellation during cleanup overrides a parallel failure', async () => {
  const parent = Routine.createContext()
  const release = Promise.withResolvers()
  const group = Routine.parallel(parent, {
    first: async () => {
      throw new Error('task failed')
    },
    second: async child => {
      await release.promise
      assert.equal(child.cancelled, true)
      parent.cancel()
    },
  })
  await new Promise(resolve => setImmediate(resolve))
  release.resolve()
  await assert.rejects(group, { name: 'AbortError' })
})

test('elapsed time rejects a late value before the timeout callback can run', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const root = Routine.createContext()
  const late = Routine.withTimeout(root, 10, async () => {
    now += 11
    return 'late'
  })

  await assert.rejects(late, { name: 'TimeoutError' })
  assert.equal(root.cancelled, false)
})

test('an inherited deadline stops new requests and siblings before the timer is delivered', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const root = Routine.createContext()
  const started = []
  const query = bindQuery(async () => started.push('query'))

  const pending = Routine.withTimeout(root, 10, async parent => {
    return await Routine.parallel(parent, {
      first: async child => {
        now += 11
        return await Routine.run(child, query)
      },
      second: async () => started.push('sibling'),
    })
  })

  await assert.rejects(pending, { name: 'TimeoutError' })
  assert.deepEqual(started, [])
  assert.equal(root.cancelled, false)
})

test('successful groups close their own scope and preserve key order', async () => {
  const root = Routine.createContext()
  const release = Promise.withResolvers()
  let scope
  const result = await Routine.parallel(root, {
    z: async child => {
      scope = child
      await release.promise
      return 0
    },
    a: async () => {
      release.resolve()
      return false
    },
  })

  assert.deepEqual(Object.keys(result), ['z', 'a'])
  assert.deepEqual(result, { z: 0, a: false })
  assert.equal(scope.cancelled, true)
  assert.equal(root.cancelled, false)
})

test('parent cancellation stops parallel work even if a callback recovers', async () => {
  const root = Routine.createContext()
  await assert.rejects(
    Routine.parallel(root, {
      recover: async child => {
        root.cancel()
        assert.equal(child.cancelled, true)
        return 'fallback'
      },
    }),
    { name: 'AbortError' },
  )

  let started = false
  await assert.rejects(
    Routine.parallel(root, {
      late: async () => {
        started = true
      },
    }),
    { name: 'AbortError' },
  )
  assert.equal(started, false)
  await assert.rejects(Routine.parallel({}), /compiled shared loader/)
})

test('sleep observes cancellation and releases its timer and abort listener', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const clear = t.mock.method(globalThis, 'clearTimeout')
  const root = Routine.createContext()
  const signal = await Routine.run(
    root,
    bindQuery(async (_, signal) => signal),
  )
  await Routine.sleep(root, 0)
  let finished = false
  const pending = Routine.sleep(root, 25).then(() => {
    finished = true
  })
  t.mock.timers.tick(24)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(finished, false)

  t.mock.timers.tick(1)
  await pending
  assert.equal(getEventListeners(signal, 'abort').length, 0)

  const long = Routine.sleep(root, 2147483647)
  root.cancel()

  await assert.rejects(long, { name: 'AbortError' })
  assert.equal(clear.mock.callCount(), 1)
  assert.equal(getEventListeners(signal, 'abort').length, 0)
  await assert.rejects(Routine.sleep(root, 0), { name: 'AbortError' })
})

test('timeouts wait for cleanup and keep the first cancellation reason', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const root = Routine.createContext()
  const release = Promise.withResolvers()
  const trace = []
  const pending = Routine.withTimeout(root, 10, async child => {
    try {
      await Routine.sleep(child, 1000)
    } catch (error) {
      trace.push(error.name)
      return 'late fallback'
    } finally {
      await release.promise
      trace.push('cleaned')
    }
  }).finally(() => trace.push('finished'))
  t.mock.timers.tick(10)
  await new Promise(resolve => setImmediate(resolve))

  assert.deepEqual(trace, ['TimeoutError'])
  assert.equal(root.cancelled, false)
  release.resolve()

  await assert.rejects(pending, { name: 'TimeoutError' })
  assert.deepEqual(trace, ['TimeoutError', 'cleaned', 'finished'])
  const nested = Routine.withTimeout(root, 5, async child =>
    Routine.withTimeout(child, 100, async inner => Routine.sleep(inner, 1000)),
  )
  t.mock.timers.tick(5)
  await assert.rejects(nested, { name: 'TimeoutError' })

  const cancelled = Routine.withTimeout(root, 50, async child => {
    try {
      await Routine.sleep(child, 500)
    } catch {
      throw new Error('late failure')
    }
  })
  root.cancel()
  await assert.rejects(cancelled, { name: 'AbortError' })
})

test('timeouts close on success and failure and reject invalid durations before starting', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const clear = t.mock.method(globalThis, 'clearTimeout')
  const root = Routine.createContext()
  let scope

  assert.equal(
    await Routine.withTimeout(root, 100, async child => {
      scope = child
      return 42
    }),
    42,
  )
  assert.equal(scope.cancelled, true)

  const failure = new Error('original')
  await assert.rejects(
    Routine.withTimeout(root, 50, async () => {
      throw failure
    }),
    e => e === failure,
  )
  assert.equal(clear.mock.callCount(), 2)

  let started = false
  const task = async () => {
    started = true
  }

  for (const ms of [-1, 0.5, Infinity, NaN, 2147483648]) {
    await assert.rejects(Routine.sleep(root, ms), RangeError)
    await assert.rejects(Routine.withTimeout(root, ms, task), RangeError)
  }

  await assert.rejects(Routine.withTimeout(root, 0, task), { name: 'TimeoutError' })
  root.cancel()

  await assert.rejects(Routine.withTimeout(root, 0, task), { name: 'AbortError' })
  await assert.rejects(Routine.withTimeout(5, task), /compiled shared loader/)
  await assert.rejects(Routine.sleep(5), /compiled shared loader/)
  assert.equal(started, false)
})
