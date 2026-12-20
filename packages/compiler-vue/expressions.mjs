// Expressions carry their Go type so unsupported JS coercions fail at build time.
export function field(name) {
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error(`Invalid binding name: ${name}`)
  return name === 'id' ? 'ID' : name[0].toUpperCase() + name.slice(1)
}

export function expect(value, type) {
  if (type === 'float64' && value.type === 'int') return `float64(${value.code})`
  if (value.type !== type) throw new Error(`Expected ${type}, got ${value.type} for ${value.code}`)
  return value.code
}

export function display(value, imports) {
  if (value.type === 'int' || value.type === 'bool') imports.add('strconv')
  switch (value.type) {
    case 'string': return value.code
    case 'bool': return `strconv.FormatBool(${value.code})`
    case 'int': return `strconv.Itoa(${value.code})`
    case 'float64': return `ssr.NumberString(${value.code})`
    case 'optionalString': return `ssr.OrString(${value.code}, "")`
    default: throw new Error(`Cannot interpolate ${value.type}`)
  }
}

export function goType(type) {
  return type === 'optionalString' ? 'ssr.Optional[*string]' : type
}

// Keep the branches separate so the unused side never runs (e.g. filter).
export function resultBody(value) {
  return value.branches ?? `return ${value.code}`
}

export function expression(node, scope, models, imports) {
  const sub = child => expression(child, scope, models, imports)
  switch (node.type) {
    case 'Identifier':
      if (scope.has(node.name)) {
        const binding = scope.get(node.name)
        binding.used = true
        if (binding.ref) throw new Error(`Read ${node.name}.value in setup`)
        return binding
      }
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
        if (type.startsWith('[]')) return { type: 'int', code: `len(${code})` }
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
        if (!list.type.startsWith('[]') || node.arguments.length !== 1 ||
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
      return { type: target.result, code: `${target.code}(${args.join(', ')})` }
    }
    case 'ConditionalExpression': {
      const test = expect(sub(node.test), 'bool')
      const yes = sub(node.consequent)
      const no = sub(node.alternate)
      const type = no.type === 'float64' ? no.type : yes.type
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
          if (value.type === 'optionalString') throw new Error('Use ?? before string interpolation')
          parts.push(display(value, imports))
        }
      }
      return { type: 'string', code: parts.join(' + ') || '""' }
    }
    case 'UnaryExpression':
      if (node.operator === '!') return { type: 'bool', code: `!(${expect(sub(node.argument), 'bool')})` }
      break
    case 'LogicalExpression': {
      const left = sub(node.left)
      const right = sub(node.right)
      if (node.operator === '??') {
        return { type: 'string', code: `ssr.OrString(${expect(left, 'optionalString')}, ${expect(right, 'string')})` }
      }
      return { type: 'bool', code: `(${expect(left, 'bool')} ${node.operator} ${expect(right, 'bool')})` }
    }
    case 'BinaryExpression': {
      const op = node.operator
      const left = sub(node.left)
      if (['===', '!=='].includes(op) && node.right.type === 'NullLiteral') {
        const test = `ssr.IsNull(${expect(left, 'optionalString')})`
        return { type: 'bool', code: op === '===' ? test : '!' + test }
      }
      const right = sub(node.right)
      if (op === '+' && left.type === 'string') {
        return { type: 'string', code: `(${left.code} + ${expect(right, 'string')})` }
      }
      if (['int', 'float64'].includes(left.type) && ['int', 'float64'].includes(right.type) &&
          ['+', '-', '*', '/', '===', '!==', '<', '>', '<=', '>='].includes(op)) {
        const arithmetic = ['+', '-', '*', '/'].includes(op)
        const numeric = arithmetic || left.type !== right.type ? 'float64' : left.type
        const operator = op.length === 3 ? op.slice(0, 2) : op
        return { type: arithmetic ? 'float64' : 'bool',
          code: `(${expect(left, numeric)} ${operator} ${expect(right, numeric)})` }
      }
      if (['===', '!=='].includes(op) && ['bool', 'string'].includes(left.type)) {
        return { type: 'bool', code: `(${left.code} ${op.slice(0, 2)} ${expect(right, left.type)})` }
      }
      break
    }
  }
  throw new Error(`Unsupported expression: ${node.type} ${node.operator ?? ''}`.trim())
}
