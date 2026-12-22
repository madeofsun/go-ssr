import { properties } from './attributes.mjs'
import { inferredRecord } from './spread.mjs'
import { expect, field, goType } from './types.mjs'

// A child determines the types available to its parent's slot callbacks.
// Keep the ordinary slot table for unscoped content. Only components with
// scoped outlets need extra, statically typed callback fields.
export function slotContract(component, models) {
  const outlets = new Map()
  const scoped = new Map()
  let dynamic = false
  const name = 'slots' + component

  function outlet(key, props, read) {
    const pairs = properties(props)
    if (key.type !== 'StringLiteral') {
      dynamic = true
      if (pairs.length || scoped.size) throw new Error('Dynamic slot outlets require unscoped slots')
      return `slots.Get(${expect(read(key), 'string')})`
    }
    const slot = key.value
    if (dynamic && pairs.length) throw new Error('Dynamic slot outlets require unscoped slots')
    const fields = Object.create(null)
    const values = new Map()
    for (const [k, expr] of pairs) {
      const col = field(k)
      if (values.has(col)) throw new Error(`Duplicate slot field ${k}`)
      const value = read(expr)
      if (value.type === 'function') throw new Error('Slot props must be data')
      const type = value.type === 'int' ? 'float64' : value.type
      goType(type)
      fields[k] = type
      values.set(col, expect(value, type))
    }
    const type = pairs.length ? inferredRecord(fields, models) : null
    if (outlets.has(slot) && outlets.get(slot) !== type) {
      throw new Error(`Slot ${slot} must always provide the same fields in the same order and types`)
    }
    outlets.set(slot, type)
    if (!type) return `slots.Get(${JSON.stringify(slot)})`
    if (!scoped.has(slot)) scoped.set(slot, { id: 'render' + scoped.size, type })
    const args = Array.from(values, ([col, code]) => col + ': ' + code)
    return `ssr.BindSlot(slots.${scoped.get(slot).id}, &${type.slice(1)}{${args.join(', ')}})`
  }

  function declaration() {
    if (!scoped.size) return ''
    const fields = Array.from(scoped.values(), ({ id, type }) => `${id} func(string, ${type})`)
    const cases = Array.from(scoped, ([key, { id }]) => `case ${JSON.stringify(key)}: return s.${id} != nil`)
    return `type ${name} struct {
      ssr.Slots
      ${fields.join('\n')}
    }
    func (s ${name}) Has(key string) bool {
      switch key {
      ${cases.join('\n')}
      }
      return s.Slots.Has(key)
    }`
  }

  function provide(table) {
    const plain = []
    const fields = []
    for (const [key, fn] of table) {
      const prop = scoped.get(key)
      if (prop) fields.push(prop.id + ': ' + fn)
      else plain.push(`{Name: ${JSON.stringify(key)}, Render: ${fn}},`)
    }
    const slots = plain.length ? `ssr.Slots{\n${plain.join('\n')}\n}` : 'nil'
    if (!scoped.size) return slots
    if (plain.length) fields.unshift('Slots: ' + slots)
    return `${name}{${fields.join(', ')}}`
  }

  return { outlet, declaration, provide, scoped, get type() { return scoped.size ? name : 'ssr.Slots' } }
}

export function slotBindings(scope, param, type, code, models) {
  if (param.type === 'Identifier' && param.name === '_') return scope
  if (!type) throw new Error('Expected a child outlet that provides slot props')
  const inner = new Map(scope)
  if (param.type === 'Identifier') {
    inner.set(param.name, { type, code })
  } else if (param.type === 'ObjectPattern') {
    const fields = models.get(type)
    for (const prop of param.properties) {
      const key = prop.key?.name ?? prop.key?.value
      if (prop.type !== 'ObjectProperty' || prop.computed || prop.value.type !== 'Identifier') {
        throw new Error('Use shallow slot destructuring without defaults or rest')
      }
      if (!Object.hasOwn(fields, key)) throw new Error(`Unknown slot prop ${key}`)
      inner.set(prop.value.name, { type: fields[key], code: code + '.' + field(key) })
    }
  } else throw new Error('Use a slot props identifier or shallow destructuring')
  return inner
}
