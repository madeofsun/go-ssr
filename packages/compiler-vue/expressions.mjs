import { baseType, expect, goType, isArray, isLiteral, isOptional, isRecord, optionalScalar, union } from './types.mjs'
export { expect, goType } from './types.mjs'

// Expressions carry their Go type so unsupported JS coercions fail at build time.
export function field(name) {
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error(`Invalid binding name: ${name}`)
  return name === 'id' ? 'ID' : name[0].toUpperCase() + name.slice(1)
}

export function display(value, imports) {
  if (optionalScalar(value.type)) return `ssr.OptionalText(${value.code})`
  if (isLiteral(value.type)) return '""'
  if (value.type === 'int' || value.type === 'bool') imports.add('strconv')
  switch (value.type) {
    case 'string': return value.code
    case 'bool': return `strconv.FormatBool(${value.code})`
    case 'int': return `strconv.Itoa(${value.code})`
    case 'float64': return `ssr.NumberString(${value.code})`
    default: throw new Error(`Cannot interpolate ${value.type}`)
  }
}

// Keep the branches separate so the unused side never runs (e.g. filter).
export function resultBody(value) {
  return value.branches ?? `return ${value.code}`
}

export function expression(node, scope, models, imports) {
  const sub = child => expression(child, scope, models, imports)
  switch (node.type) {
    case 'NullLiteral':
      return { type: 'null' }
    case 'Identifier':
      if (scope.has(node.name)) {
        const binding = scope.get(node.name)
        binding.used = true
        if (binding.ref) throw new Error(`Read ${node.name}.value in setup`)
        return binding
      }
      if (node.name === 'undefined') return { type: 'undefined' }
      throw new Error(`Unknown identifier ${node.name}`)
    case 'ArrayExpression': {
      const items = node.elements.map(sub)
      if (!items.length) throw new Error('Empty arrays require a declared element type')
      const type = items[0].type === 'int' ? 'float64' : items[0].type
      if (!['string', 'bool', 'float64'].includes(type)) throw new Error('Expected scalar array items')
      return { type: '[]' + type, code: `[]${type}{${items.map(v => expect(v, type)).join(', ')}}` }
    }
    case 'StringLiteral':
      return { type: 'string', code: JSON.stringify(node.value) }
    case 'BooleanLiteral':
      return { type: 'bool', code: String(node.value) }
    case 'NumericLiteral':
      if (Number.isSafeInteger(node.value)) return { type: 'int', code: String(node.value) }
      if (Number.isFinite(node.value)) return { type: 'float64', code: `float64(${node.value})` }
      break
    case 'OptionalMemberExpression': {
      if (node.computed || !node.optional) break
      const owner = sub(node.object)
      const base = baseType(owner.type)
      const key = node.property.name
      if (!isOptional(owner.type)) throw new Error('Expected an optional value before ?.')
      let member
      if (key === 'length' && (isArray(base) || base === 'string')) {
        member = { type: 'int', code: isArray(base) ? 'len(*value)' : 'ssr.StringLen(*value)' }
      } else {
        const type = models.get(base)?.[key]
        if (!type) throw new Error(`Unknown field ${base}.${key}`)
        member = { type, code: 'value.' + field(key) }
      }
      const type = union([member.type, 'undefined'])
      return { type, code: `func() ${goType(type)} { value := ${owner.code}; if value == nil { return nil }; return ${expect(member, type)} }()` }
    }
    case 'MemberExpression': {
      if (node.computed) break
      const key = node.property.name
      if (node.object.type === 'MemberExpression' && !node.object.computed &&
          node.object.object.name === '_ctx' && node.object.property.name === '$slots') {
        return { type: 'bool', code: `(slots.Get(${JSON.stringify(key)}) != nil)` }
      }
      const local = node.object.type === 'Identifier' && scope.get(node.object.name)
      if (local?.ref && key === 'value') {
        local.ref.used = true
        return local.ref
      }
      if (local?.members) {
        const member = local.members.get(key)
        if (!member) throw new Error(`Unknown template binding ${key}`)
        member.used = true
        return member
      }
      const { type, code } = sub(node.object)
      if (key === 'length') {
        if (isArray(type)) return { type: 'int', code: `len(${code})` }
        if (type === 'string') return { type: 'int', code: `ssr.StringLen(${code})` }
      }
      const fields = models.get(type)
      if (!fields || !Object.hasOwn(fields, key)) throw new Error(`Unknown field ${type}.${key}`)
      const target = code.startsWith('&') ? code.slice(1) : code
      return { type: fields[key], code: `${target}.${field(key)}` }
    }
    case 'CallExpression': {
      const fn = node.callee
      if (fn.type === 'MemberExpression' && !fn.computed && fn.property.name === 'filter') {
        const list = sub(fn.object)
        const [callback] = node.arguments
        if (!isArray(list.type) || node.arguments.length !== 1 ||
            callback?.type !== 'ArrowFunctionExpression' || callback.async ||
            callback.params.length !== 1 || callback.params[0].type !== 'Identifier') {
          throw new Error('filter requires an array of records and a synchronous predicate')
        }
        const inner = new Map(scope)
        if (!models.has('*' + list.type.slice(2))) throw new Error('filter requires an array of records')
        const item = { type: '*' + list.type.slice(2), code: 'item' + scope.size }
        inner.set(callback.params[0].name, item)
        const test = expression(callback.body, inner, models, imports)
        const predicate = `func(${item.code} ${item.type}) bool { return ${expect(test, 'bool')} }`
        return { type: list.type, code: `ssr.Filter(${list.code}, ${predicate})` }
      }
      if (fn.type !== 'Identifier' && !(fn.type === 'MemberExpression' &&
          fn.object.name === '_ctx' && scope.get('_ctx')?.members?.get(fn.property.name)?.type === 'function')) break
      const target = sub(fn)
      if (target.type !== 'function' || target.params.length !== node.arguments.length || node.typeParameters) {
        throw new Error(`Unsupported function or argument count for ${target.code}`)
      }
      const args = node.arguments.map((arg, i) => expect(sub(arg), target.params[i]))
      const code = `${target.code}(${args.join(', ')})`
      if (target.code === 'ssr.FormatFixed') return { type: target.result, code, write: `out.Fixed(${args.join(', ')})` }
      return { type: target.result, code }
    }
    case 'ConditionalExpression': {
      const test = expect(sub(node.test), 'bool')
      const yes = sub(node.consequent)
      const no = sub(node.alternate)
      const type = [yes, no].some(v => isLiteral(v.type) || isOptional(v.type))
        ? union([yes.type, no.type]) : no.type === 'float64' ? no.type : yes.type
      if (type === 'function') break
      const branches = `if ${test} { return ${expect(yes, type)} }; return ${expect(no, type)}`
      return { type, branches, code: `func() ${goType(type)} { ${branches} }()` }
    }
    case 'TemplateLiteral': {
      const parts = []
      for (const [i, part] of node.quasis.entries()) {
        if (part.value.cooked) parts.push(JSON.stringify(part.value.cooked))
        if (node.expressions[i]) {
          const value = sub(node.expressions[i])
          if (optionalScalar(value.type)) parts.push(`ssr.StringValue(${value.code})`)
          else if (isLiteral(value.type)) parts.push(JSON.stringify(value.type))
          else parts.push(display(value, imports))
        }
      }
      return { type: 'string', code: parts.join(' + ') || '""' }
    }
    case 'UnaryExpression':
      if (node.operator === '!') return { type: 'bool', code: `!(${expect(sub(node.argument), 'bool')})` }
      if (node.operator === '-') return { type: 'float64', code: `-ssr.Number(${expect(sub(node.argument), 'float64')})` }
      break
    case 'LogicalExpression': {
      const left = sub(node.left)
      const base = baseType(left.type)
      const right = node.operator === '??' && isArray(base) && node.right.type === 'ArrayExpression' && !node.right.elements.length
        ? { type: base, code: base + '{}' } : sub(node.right)
      if (node.operator === '??') {
        if (isLiteral(left.type)) return right
        if (!isOptional(left.type)) throw new Error('Expected an optional value before ??')
        const type = union([base, right.type])
        const helper = isOptional(type) || isRecord(type) ? 'CoalesceOptional' : 'Coalesce'
        return { type, code: `ssr.${helper}(${left.code}, func() ${goType(type)} { return ${expect(right, type)} })` }
      }
      return { type: 'bool', code: `(${expect(left, 'bool')} ${node.operator} ${expect(right, 'bool')})` }
    }
    case 'BinaryExpression': {
      const op = node.operator
      const left = sub(node.left)
      const right = sub(node.right)
      if (['===', '!=='].includes(op) && [left, right].some(v => isLiteral(v.type) || isOptional(v.type))) {
        let test
        if (isLiteral(left.type) && isLiteral(right.type)) {
          test = String(left.type === right.type)
        } else {
          if (isLiteral(left.type) || isLiteral(right.type)) {
            const [literal, other] = isLiteral(left.type) ? [left, right] : [right, left]
            if (!isOptional(other.type) || !other.type.split('|').includes(literal.type)) {
              throw new Error(`Cannot compare ${other.type} with ${literal.type}`)
            }
            test = `(${other.code} == nil)`
          } else {
            const type = union([left.type, right.type])
            optionalScalar(type)
            test = `ssr.Equal(${expect(left, type)}, ${expect(right, type)})`
          }
        }
        return { type: 'bool', code: op === '===' ? test : '!' + test }
      }
      if (op === '+' && left.type === 'string') {
        return { type: 'string', code: `(${left.code} + ${expect(right, 'string')})` }
      }
      if (['int', 'float64'].includes(left.type) && ['int', 'float64'].includes(right.type) &&
          ['+', '-', '*', '/', '===', '!==', '<', '>', '<=', '>='].includes(op)) {
        const arithmetic = ['+', '-', '*', '/'].includes(op)
        const numeric = arithmetic || left.type !== right.type ? 'float64' : left.type
        const operator = op.length === 3 ? op.slice(0, 2) : op
        const a = expect(left, numeric)
        const code = `(${arithmetic ? 'ssr.Number(' + a + ')' : a} ${operator} ${expect(right, numeric)})`
        // Force JS rounding before Go can fuse a product with a later add or subtract.
        return { type: arithmetic ? 'float64' : 'bool', code: op === '*' ? 'float64' + code : code }
      }
      if (['===', '!=='].includes(op) && ['bool', 'string'].includes(left.type)) {
        return { type: 'bool', code: `(${left.code} ${op.slice(0, 2)} ${expect(right, left.type)})` }
      }
      break
    }
  }
  throw new Error(`Unsupported expression: ${node.type} ${node.operator ?? ''}`.trim())
}
