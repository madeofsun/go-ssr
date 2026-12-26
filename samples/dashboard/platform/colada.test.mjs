import assert from 'node:assert/strict'
import test from 'node:test'
import { defineApp } from '@go-ssr/platform-vue'
import { colada } from '@go-ssr/platform-vue/colada'
import { renderPage } from '@go-ssr/platform-vue/server'
import { useQueryCache, useQuery } from '@pinia/colada'
import { h } from 'vue'

const key = ['example', '</script>&\u2028']
test('Colada restores relative ages before navigation, isolates requests and hydrates once', async () => {
  let calls = 0
  const options = { key, staleTime: 60000, query: async () => ++calls }
  const root = {
    setup() {
      const { data } = useQuery(options)
      return () => h('p', String(data.value))
    },
  }
  const app = defineApp({ root, routes: [{ path: '/', component: root }], middleware: {}, colada })
  const page = async (value, ageMs) => {
    const nav = await app.navigate('/', { queries: [{ key, data: value, ageMs }] })
    const cache = useQueryCache(nav.pinia)
    const state = await cache.refresh(cache.ensure(options))
    const rendered = await renderPage(nav)
    assert.deepEqual(rendered.stores, {})
    assert.equal(rendered.html, '<p>' + String(state.data) + '</p>')
    assert.equal(rendered.queries.length, 1)
    const scripts = rendered.stateScripts()
    assert.ok(scripts.includes('id="colada-state"'))
    assert.ok(!scripts.includes('_pc_query') && !scripts.includes(key[1]))
    return state.data
  }
  assert.deepEqual(await Promise.all([page(false, 10), page(null, 0)]), [false, null])
  assert.equal(calls, 0)
  assert.equal(await page(0, 60000), 1)
  assert.equal(calls, 1)
})
