import { fieldScope } from './symbols.js'
import { allows, baseType, expect, field, goType, isArray, isLiteral, isRecord, type TypedValue } from './types.js'

// A JS array of records holds references. Native slices hold immutable
// record values, so dereference each individual item when inserting it.
export const arrayValue = (node, evaluate, models, declared) => {
  const hint = declared && baseType(declared)
  let type = isArray(hint ?? '') ? hint : undefined
  const parts: {
    spread: boolean
    code: string
  }[] = []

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
  const size = parts.map(({ spread }, i) => (spread ? `len(part${i})` : '1')).join(' + ')
  lines.push(`result := make(${type}, 0, ${size})`)
  parts.forEach(({ spread }, i) => lines.push(`result = append(result, part${i}${spread ? '...' : ''})`))
  return { type, code: `func() ${type} {\n${lines.join('\n')}\nreturn result\n}()` }
}

export const recordFields = (models, type: string): Record<string, string> => {
  const fields = models.get(type)
  if (!fields || !isRecord(type)) throw new Error('Spread requires a present record with known fields')
  return fields
}

// Every file can see the same named types. Intern inferred structs only in
// their defining file, so an identical slot shape elsewhere never creates
// a dependency on an unrelated package.
export type RecordFields = Record<string, string>
export type ModelTable = Map<string, RecordFields>
export type SourceFile = ReturnType<typeof sourceFile>

export const sourceFile = (records: ModelTable = new Map()) => {
  const declarations: string[] = []
  const shapes = new Map<string, string>()
  const models = {
    get: (name: string) => records.get(name),
    has: (name: string) => records.has(name),
    set: (name: string, fields: RecordFields) => records.set(name, fields),
    infer(fields: RecordFields): string {
      const shape = JSON.stringify(fields)
      if (shapes.has(shape)) return shapes.get(shape)!
      const type = '*_spread' + records.size
      shapes.set(shape, type)
      records.set(type, fields)
      const declare = fieldScope()
      const members = Object.entries(fields).map(([key, t]) => declare(key) + ' ' + goType(t))
      declarations.push(`type ${type.slice(1)} struct {\n${members.join('\n')}\n}`)
      return type
    },
  }

  return { declarations, models, renders: [] as string[] }
}

type SpreadField = {
  source: Record<string, string>
  key?: never
}

type ExplicitField = {
  key: string
  source?: never
}

type ObjectStep = { value: TypedValue } & (SpreadField | ExplicitField)

export const objectValue = (node, evaluate, models, declared) => {
  const hint = declared && baseType(declared)
  const target = models.get(hint)
  const fields = Object.create(null)
  const steps: ObjectStep[] = []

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

  // Reuse the first spread's type if later properties only override existing fields.
  let type = hint
  if (!target) {
    const first = steps[0]
    const sameShape = first?.source && Object.keys(fields).every(key => Object.hasOwn(first.source, key))
    type = sameShape ? first.value.type : models.infer(fields)
  }

  const result: Record<string, string> = models.get(type)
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

// Structural values can cross a package boundary without sharing a named
// declaration. Copy the expected fields once, preserving nullable pointers.
export const convertRecord = (value: TypedValue, target: string, models): TypedValue => {
  const source = baseType(value.type)
  const type = baseType(target)
  const fields = recordFields(models, source)
  const parts: string[] = []
  const optional = value.type !== source
  if (optional && !allows(target, value.type.slice(source.length + 1))) {
    throw new Error(`Expected ${target}, got ${value.type}`)
  }
  for (const [key, expected] of Object.entries(recordFields(models, type))) {
    if (!Object.hasOwn(fields, key)) {
      if (allows(expected, 'undefined')) continue
      throw new Error('Missing record field ' + key)
    }
    const name = field(key)
    const member = { type: fields[key], code: 'source.' + name }
    const nested = isRecord(expected) && isRecord(member.type) && baseType(expected) !== baseType(member.type)
    parts.push(name + ': ' + expect(nested ? convertRecord(member, expected, models) : member, expected))
  }
  const guard = optional ? 'if source == nil { return nil }; ' : ''
  const code = `func(source ${source}) ${type} { ${guard}return &${type.slice(1)}{${parts.join(', ')}} }(${value.code})`
  return { type: optional ? target : type, code }
}
