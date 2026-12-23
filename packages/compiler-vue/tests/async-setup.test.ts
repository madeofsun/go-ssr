import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderer, createSSRApp, h, Suspense } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { bindQuery } from '@go-ssr/runtime/async'
import { provideSetup, useSetup } from '@go-ssr/runtime/setup'

// Exercise Vue's Suspense error handling without a DOM or a user-defined
// onErrorCaptured hook. The dashboard also has a local fallback boundary.
const mountPending = () => {
  const { createApp } = createRenderer({
    createElement: () => ({}),
    createComment: () => ({}),
    insert() {},
    remove() {},
    parentNode() {},
    nextSibling() {},
  })
  const pending = Promise.withResolvers()
  const errors = []
  let signal
  const query = bindQuery((_, active) => {
    signal = active
    active.addEventListener('abort', () => pending.reject(active.reason), { once: true })
    return pending.promise
  })
  const Child = {
    async setup() {
      await useSetup('child')('result', query)
    },
    render: () => null,
  }
  const app = createApp({ render: () => h(Suspense, null, { default: () => h(Child) }) })
  app.config.errorHandler = error => errors.push(error)
  provideSetup(app)
  app.mount({})
  return { app, errors, signal, pending }
}

test('unmounting a pending setup cancels its query without reporting a Vue error', async () => {
  const { app, signal, errors } = mountPending()
  app.unmount()
  assert.ok(signal.aborted)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(errors, [])
})

test('even an AbortError reaches the app handler when setup is still active', async t => {
  const { app, pending, errors } = mountPending()
  t.after(() => app.unmount())
  const failure = new DOMException('External abort', 'AbortError')
  pending.reject(failure)
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(errors.length, 1)
  assert.equal(errors[0], failure)
})

// A missed hydration key will attempt to run the deliberately absent loader.
test('async parent completion order cannot swap nested setup results across instances or apps', async () => {
  const values = {
    '/0@row:name': 'first',
    '/1@row:name': 'second',
    '/0@row/0@cell:price': 0,
    '/1@row/0@cell:price': 42,
  }

  const render = async snapshot => {
    const gate = Promise.withResolvers()
    const Cell = {
      async setup() {
        const load = useSetup('cell')
        const price = await load('price')
        return () => h('b', String(price))
      },
    }
    const Row = {
      async setup() {
        const load = useSetup('row')
        const name = await load('name')
        if (name === 'first') {
          await gate.promise
        } else {
          gate.resolve()
        }

        return () => h('div', [name, h(Cell)])
      },
    }
    const app = createSSRApp({ render: () => h('main', [h(Row), h(Row)]) })
    provideSetup(app, snapshot)
    return renderToString(app)
  }

  const expected = '<main><div>first<b>0</b></div><div>second<b>42</b></div></main>'
  const second = { ...values, '/1@row/0@cell:price': 59 }
  assert.deepEqual(await Promise.all([render(values), render(second), render(values)]), [
    expected,
    expected.replace('42', '59'),
    expected,
  ])
})
