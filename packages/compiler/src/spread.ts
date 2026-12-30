import { fieldScope } from './symbols.js'
import {
  allows,
  baseType,
  expect,
  field,
  goType,
  isArray,
  isLiteral,
  isNativeRecord,
  isRecord,
  type ExpressionResult,
  type TypedValue,
} from './types.js'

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

type RecordCopies = Map<
  string,
  {
    name: string
    declaration: string
    body: string
  }
>

const recordLiteral = (source: string, type: string, access: string, models, copies: RecordCopies) => {
  const fields = recordFields(models, source)
  const parts: string[] = []
  for (const [key, expected] of Object.entries(recordFields(models, type))) {
    if (!Object.hasOwn(fields, key)) {
      if (allows(expected, 'undefined')) continue
      throw new Error('Missing record field ' + key)
    }
    const name = field(key)
    const member = { type: fields[key], code: access + '.' + name }
    parts.push(name + ': ' + expect(copyFields(member, expected, models, copies), expected))
  }
  return `${type.slice(1)}{${parts.join(', ')}}`
}

// Declare each converter before following its fields. A child of the same
// type can then call it at runtime, regardless of the depth of the input.
const recursiveCopy = (from: string, to: string, models, copies: RecordCopies) => {
  const key = from + '->' + to
  const known = copies.get(key)
  if (known) return known.name

  const name = 'copyRecord' + copies.size
  const copy = { name, declaration: `var ${name} func(${from}) ${to}`, body: '' }
  copies.set(key, copy)
  const literal = recordLiteral(from, to, 'source', models, copies)
  copy.body = `${name} = func(source ${from}) ${to} {
    if source == nil { return nil }
    return &${literal}
  }`
  return name
}

const copyFields = (
  value: ExpressionResult,
  target: string,
  models,
  copies: RecordCopies,
  root = false,
): ExpressionResult => {
  const source = baseType(value.type)
  const type = baseType(target)
  if (source === type || isArray(source) !== isArray(type)) return value
  const array = isArray(source)
  const from = array ? '*' + source.slice(2) : source
  const to = array ? '*' + type.slice(2) : type
  if (!models.has(from) || !models.has(to)) return value
  const anonymous = from.startsWith('*_spread') || from.startsWith('*struct{') || to.startsWith('*struct{')
  const contract = isNativeRecord(from) || isNativeRecord(to)
  if (root && !anonymous && !contract) return value

  const optional = value.type !== source
  if (optional && !allows(target, value.type.slice(source.length + 1))) {
    throw new Error(`Expected ${target}, got ${value.type}`)
  }
  const result = optional ? target : type
  // Two signatures may enter the same cycle at different records, so
  // one side of a recursive pair can still be an anonymous struct.
  const mayRecur = contract || !anonymous
  const copy = mayRecur && recursiveCopy(from, to, models, copies)
  const guard = optional ? 'if source == nil { return nil }; ' : ''
  if (array) {
    const literal = copy ? `*${copy}(&items[i])` : recordLiteral(from, to, 'items[i]', models, copies)
    const items = optional ? '*source' : 'source'
    const code = `func(source ${goType(value.type)}) ${goType(result)} {
      ${guard}items := ${items}
      converted := make(${type}, len(items))
      for i := range items {
        converted[i] = ${literal}
      }
      return ${optional ? '&' : ''}converted
    }(${value.code})`
    return { type: result, code }
  }
  if (copy) return { type: result, code: `${copy}(${value.code})` }
  const literal = recordLiteral(from, to, 'source', models, copies)
  const code = `func(source ${source}) ${type} { ${guard}return &${literal} }(${value.code})`
  return { type: result, code }
}

// Check and copy fields in the target's declaration order. Keep local
// conversion functions scoped to this expression.
export const convertRecords = (value: ExpressionResult, target: string | undefined, models): ExpressionResult => {
  if (!target || !value.type || value.type === target) return value
  const copies: RecordCopies = new Map()
  const result = copyFields(value, target, models, copies, true)
  if (!copies.size) return result

  const functions = [...copies.values()]
  const code = `func() ${goType(result.type)} {
    ${functions.map(fn => fn.declaration).join('\n')}
    ${functions.map(fn => fn.body).join('\n')}
    return ${result.code}
  }()`
  return { type: result.type, code }
}
