import { allows, baseType, expect, field, goType, isArray, isLiteral, isRecord } from './types.mjs'

// A JS array of records holds references. Native slices hold immutable
// record values, so dereference each individual item when inserting it.
export function arrayValue(node, evaluate, models, declared) {
  const hint = declared && baseType(declared)
  let type = isArray(hint ?? '') ? hint : undefined
  const parts = []
  for (const element of node.elements) {
    if (!element) throw new Error('Sparse arrays are unsupported')
    const spread = element.type === 'SpreadElement'
    const item = type?.slice(2)
    const expected = models.has('*' + item) ? '*' + item : item
    const value = spread ? evaluate(element.argument, type) : evaluate(element, expected)
    if (spread) {
      if (!isArray(value.type)) throw new Error('Spread requires a present array')
      type ??= value.type
      parts.push({ spread, code: expect(value, type) })
    } else {
      const actual = value.type === 'int' ? 'float64' : value.type
      const scalar = ['string', 'bool', 'float64'].includes(actual)
      if (!scalar && !models.has(actual)) throw new Error('Expected scalar or record array items')
      type ??= '[]' + actual.replace(/^\*/, '')
      const code = expect(value, expected ?? actual)
      parts.push({ spread, code: scalar ? code : '*(' + code + ')' })
    }
  }
  if (!type) throw new Error('Empty arrays require a declared element type')
  if (!parts.some(p => p.spread)) return { type, code: type + '{' + parts.map(p => p.code).join(', ') + '}' }

  // Evaluate inputs once, left to right, then allocate independent storage.
  const lines = parts.map(({ code }, i) => `part${i} := ${code}`)
  const size = parts.map(({ spread }, i) => spread ? `len(part${i})` : '1').join(' + ')
  lines.push(`result := make(${type}, 0, ${size})`)
  parts.forEach(({ spread }, i) => lines.push(`result = append(result, part${i}${spread ? '...' : ''})`))
  return { type, code: `func() ${type} {\n${lines.join('\n')}\nreturn result\n}()` }
}

export function recordFields(models, type) {
  const fields = models.get(type)
  if (!fields || !isRecord(type)) throw new Error('Spread requires a present record with known fields')
  return fields
}

// Inferred combinations are local Go structs. They never cross a JSON
// boundary and require neither reflection nor a runtime property map.
export function inferredRecord(fields, models) {
  const shape = JSON.stringify(fields)
  for (const [type, existing] of models) {
    if (type.startsWith('*_spread') && JSON.stringify(existing) === shape) return type
  }
  const type = '*_spread' + models.size
  models.set(type, fields)
  return type
}

export function localRecords(models) {
  const declarations = []
  for (const [type, fields] of models) {
    if (!type.startsWith('*_spread')) continue
    const members = Object.entries(fields).map(([key, t]) => field(key) + ' ' + goType(t))
    declarations.push(`type ${type.slice(1)} struct {\n${members.join('\n')}\n}`)
  }
  return declarations
}

export function objectValue(node, evaluate, models, declared) {
  const hint = declared && baseType(declared)
  const target = models.get(hint)
  const fields = Object.create(null)
  const steps = []
  for (const prop of node.properties) {
    if (prop.type === 'SpreadElement') {
      const value = evaluate(prop.argument)
      const source = recordFields(models, value.type)
      for (const [key, type] of Object.entries(source)) {
        if (Object.hasOwn(fields, key) && allows(type, 'undefined')) {
          throw new Error(`Optional spread field ${key} may overwrite a previous value. Assign it explicitly`)
        }
        fields[key] = type
      }
      steps.push({ value, source })
    } else {
      if (prop.type !== 'ObjectProperty' || prop.computed) throw new Error('Expected static record fields')
      const key = prop.key.name ?? prop.key.value
      field(key)
      const value = evaluate(prop.value, target?.[key] ?? fields[key])
      const type = value.type === 'int' ? 'float64' : value.type
      if (type === 'function') throw new Error('Record fields must be data')
      fields[key] = isLiteral(type) ? (target?.[key] ?? fields[key] ?? type) : type
      steps.push({ key, value })
    }
  }
  const first = steps[0]
  const same = first?.source && Object.keys(fields).every(k => Object.hasOwn(first.source, k))
  const type = target ? hint : same ? first.value.type : inferredRecord(fields, models)
  const result = models.get(type)
  for (const [key, t] of Object.entries(result)) {
    if (!Object.hasOwn(fields, key) && !allows(t, 'undefined')) throw new Error(`Missing record field ${key}`)
  }
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(result, key)) throw new Error(`Unknown record field ${key}`)
  }
  const lines = [`var result ${type.slice(1)}`]
  for (const { key, source, value } of steps) {
    if (!source) {
      lines.push(`result.${field(key)} = ${expect(value, result[key])}`)
    } else if (value.type === type) {
      lines.push(`result = *(${value.code})`)
    } else {
      lines.push('{', `part := ${value.code}`)
      if (!Object.keys(source).length) lines.push('_ = part')
      for (const [name, t] of Object.entries(source)) {
        const part = { type: t, code: 'part.' + field(name) }
        lines.push(`result.${field(name)} = ${expect(part, result[name])}`)
      }
      lines.push('}')
    }
  }
  return { type, code: `func() ${type} {\n${lines.join('\n')}\nreturn &result\n}()` }
}
