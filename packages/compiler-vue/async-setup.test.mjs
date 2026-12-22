import test from 'node:test'
import assert from 'node:assert/strict'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { provideSetup, useSetup } from '../runtime/setup.mjs'

// A missed hydration key will attempt to run the deliberately absent loader.
test('async parent completion order cannot swap nested setup results across instances or apps', async () => {
  const values = {
    '/0@row:name': 'first', '/1@row:name': 'second',
    '/0@row/0@cell:price': 0, '/1@row/0@cell:price': 42,
  }
  async function render(snapshot) {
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
        if (name === 'first') await gate.promise
        else gate.resolve()
        return () => h('div', [name, h(Cell)])
      },
    }
    const app = createSSRApp({ render: () => h('main', [h(Row), h(Row)]) })
    provideSetup(app, snapshot)
    return renderToString(app)
  }
  const expected = '<main><div>first<b>0</b></div><div>second<b>42</b></div></main>'
  const second = { ...values, '/1@row/0@cell:price': 59 }
  assert.deepEqual(await Promise.all([render(values), render(second), render(values)]),
    [expected, expected.replace('42', '59'), expected])
})
