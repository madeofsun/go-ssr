import assert from 'node:assert/strict'
import test from 'node:test'
import { pluginServices } from '@go-ssr/compiler-vue'

test('paired plugins expose explicitly typed hydration values to native components', () => {
  const services = pluginServices(`
    export default { setup(ctx) {
      const account = ctx.read('account')
      const owner: string = account.name
      const enabled: boolean = account.enabled
      const quantity: number = account.quantity
      return { provide: { name: owner, enabled, quantity, details: account.details } }
    }}
  `)

  assert.deepEqual(Object.fromEntries(services), {
    name: 'string',
    enabled: 'bool',
    quantity: 'float64',
    details: undefined,
  })
})

test('a spread retains its original scope when setup shadows a module constant', () => {
  const services = pluginServices(`
    const label: string = loadLabel()
    const base = { label }
    export default { setup() {
      const label: number = 2
      return { provide: { ...base, count: label } }
    }}
  `)

  assert.deepEqual(Object.fromEntries(services), { label: 'string', count: 'float64' })
})

test('mutable and destructured setup bindings hide module constants from native inference', () => {
  const services = pluginServices(`
    const name: string = loadLabel()
    const active = true
    const count = 2
    const profile = { name, active, count }
    export default { setup(ctx) {
      let name: number = 1
      const { enabled: active, entries: [count] } = ctx.read('account')
      return { provide: { ...profile, owner: name, visible: active, quantity: count } }
    }}
  `)

  assert.deepEqual(Object.fromEntries(services), {
    name: 'string',
    active: 'bool',
    count: 'float64',
    owner: undefined,
    visible: undefined,
    quantity: undefined,
  })
})

test('setup parameters and hoisted functions shadow globals before resolving aliases', () => {
  const services = pluginServices(`
    const ctx = 'global'
    const read = false
    export default { setup(ctx) {
      const reader = read
      function read() { return ctx.read('profile') }
      return { provide: { ctx, reader, theme: ctx.injections.theme } }
    }}
  `)

  assert.deepEqual(Object.fromEntries(services), { ctx: undefined, reader: undefined, theme: { from: 'theme' } })
})
