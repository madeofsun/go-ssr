import { expect, field, goType } from '@go-ssr/compiler/core'
import { properties } from './attributes.js'

// Vue adds the "_" flag to describe slot stability.
export const requireDefaultSlot = (slots, component: string) => {
  const keys = slots.type === 'ObjectExpression' ? properties(slots).map(([key]) => key) : []
  if (!keys.includes('default') || keys.some(key => key !== 'default' && key !== '_')) {
    throw new Error(`${component} requires a default slot only`)
  }
}

// A child determines the types available to its parent's slot callbacks.
// Keep the ordinary slot table for unscoped content. Only components with
// scoped outlets need extra, statically typed callback fields.
export const slotContract = (component, models) => {
  const outlets = new Map()
  const scoped = new Map()
  let dynamicType
  const name = 'slots' + component

  const outlet = (key, entries, read) => {
    const pairs = [...entries]
    const dynamic = key.type !== 'StringLiteral'
    const slot = dynamic ? null : key.value
    const nameCode = dynamic ? expect(read(key), 'string') : JSON.stringify(slot)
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

    const type = pairs.length ? models.infer(fields) : null
    if (
      (dynamic && scoped.size) ||
      (dynamic && type && [...outlets.keys()].some(k => k !== null)) ||
      (!dynamic && (dynamicType || (type && outlets.has(null))))
    ) {
      throw new Error('Use separate components for dynamic and static scoped outlets')
    }
    if (outlets.has(slot) && outlets.get(slot) !== type) {
      throw new Error(`Slot ${slot} must always provide the same fields in the same order and types`)
    }
    outlets.set(slot, type)
    if (!type) return `slots.Get(${nameCode})`
    if (dynamic) {
      dynamicType = type
    } else if (!scoped.has(slot)) {
      scoped.set(slot, { id: 'Render' + scoped.size, type })
    }

    const args = Array.from(values, ([col, code]) => col + ': ' + code)
    const fn = dynamic ? `slots[${nameCode}]` : `slots.${scoped.get(slot).id}`
    return `ssr.BindSlot(${fn}, &${type.slice(1)}{${args.join(', ')}})`
  }

  const declaration = () => {
    if (!scoped.size) return ''
    const fields = Array.from(scoped.values(), ({ id, type }) => `${id} func(*ssr.Buffer, string, ${type})`)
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

  const provide = table => {
    if (dynamicType) {
      const entries = Array.from(table, ([key, fn]) => `${JSON.stringify(key)}: ${fn}`)
      return entries.length ? `ssr.NamedSlots[${dynamicType}]{${entries.join(', ')}}` : 'nil'
    }

    const plain: string[] = []
    const fields: string[] = []

    for (const [key, fn] of table) {
      const prop = scoped.get(key)
      if (prop) {
        fields.push(prop.id + ': ' + fn)
      } else {
        plain.push(`{Name: ${JSON.stringify(key)}, Render: ${fn}},`)
      }
    }

    const slots = plain.length ? `ssr.Slots{\n${plain.join('\n')}\n}` : 'nil'
    if (!scoped.size) return slots
    if (plain.length) fields.unshift('Slots: ' + slots)
    return `${name}{${fields.join(', ')}}`
  }

  // A computed provider may also target static outlets. All possible
  // destinations must agree on the callback signature before binding a loop.
  const namedProvider = container => {
    const shapes = new Set(outlets.values())
    if (shapes.size > 1) throw new Error('Computed slot names require a single slot props shape')
    const [type] = shapes
    const entries = Array.from(scoped.keys(), key => [key, `${container}[${JSON.stringify(key)}]`])
    return {
      type,
      declaration: type ? `ssr.NamedSlots[${type}]` : 'ssr.Slots',
      value: entries.length ? provide(entries) : container,
    }
  }

  return {
    outlet,
    declaration,
    provide,
    scoped,
    namedProvider,
    get dynamicType() {
      return dynamicType
    },
    get type() {
      if (dynamicType) return `ssr.NamedSlots[${dynamicType}]`
      return scoped.size ? name : 'ssr.Slots'
    },
  }
}

export const slotBindings = (scope, param, type, code, models) => {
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
  } else {
    throw new Error('Use a slot props identifier or shallow destructuring')
  }

  return inner
}
