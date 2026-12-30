import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { compile, pluginServices, pluginServicesForFiles } from '@go-ssr/compiler-vue'

test('paired plugin signatures use the types inferred by TypeScript', () => {
  const services = pluginServices(`
    type Formatter = (value: number) => string
    const format = (value: number) => String(value)
    const double: Formatter = value => format(value * 2)
    const price = (value: number, currency?: string): string => String(value) + currency
    const base = { format, double, price }
    export default { async setup() {
      function positive(value: number) { return value > 0 }
      const tools = {
        size(items: string[]) { return items.length },
        split: (value: string) => value.split(','),
        find: (value: string) => value.length ? value : undefined,
      }
      return { provide: { ...base, positive, tools } }
    }}
  `)

  assert.deepEqual(Object.fromEntries(services), {
    format: { params: ['float64'], result: 'string' },
    double: { params: ['float64'], result: 'string' },
    price: { params: ['float64', 'string|undefined'], minArgs: 1, result: 'string' },
    positive: { params: ['float64'], result: 'bool' },
    tools: {
      fields: new Map([
        ['size', { params: ['[]string'], result: 'float64' }],
        ['split', { params: ['string'], result: '[]string' }],
        ['find', { params: ['string'], result: 'string|undefined' }],
      ]),
    },
  })
})

test('paired plugins follow project options and imports before template files exist', t => {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-types-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const compilerOptions = { noUncheckedIndexedAccess: true, paths: { '~/*': ['./src/*'] } }
  writeFileSync(join(dir, 'base.json'), JSON.stringify({ compilerOptions }))
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ extends: './base.json' }))
  const file = 'src/plugins/prices.ts'
  const sources = new Map([
    [
      file,
      `import { label, type Formatter } from '~/generated/format'
      export default { setup() {
        const format: Formatter = value => label(value)
        const first = (names: string[]) => names[0]
        return { provide: { label, format, first } }
      }}`,
    ],
  ])
  const templates = new Map([
    [
      'src/generated/format.ts',
      `export type Formatter = (value: number) => string
      export function label(value: number) { return String(value) }`,
    ],
  ])

  const services = pluginServicesForFiles(sources, pathToFileURL(dir), templates).get(file)!

  assert.deepEqual(Object.fromEntries(services), {
    label: { params: ['float64'], result: 'string' },
    format: { params: ['float64'], result: 'string' },
    first: { params: ['[]string'], result: 'string|undefined' },
  })
})

test('an unsupported provider signature only fails when shared code consumes that function', () => {
  const services = pluginServices(`
    export default { setup() {
      const format = (value: number) => String(value)
      const identity = <T>(value: T) => value
      return { provide: { format, identity } }
    }}
  `)
  const render = name =>
    compile({
      packageName: 'main',
      services,
      components: {
        Demo: {
          filename: 'Demo.go.vue',
          source: `<template><p>{{ $injections.${name}(1) }}</p></template>`,
        },
      },
    })

  assert.match(render('format'), /PluginValue\[func\(float64\) string\]/)
  assert.throws(() => render('identity'), /\$injections.identity.*non-generic/)
})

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
