// Expressions carry their Go type so unsupported JS coercions fail at build time.
export function field(name) {
  if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error(`Invalid binding name: ${name}`)
  return name === 'id' ? 'ID' : name[0].toUpperCase() + name.slice(1)
}

export function expect(value, type) {
  if (value.type !== type) throw new Error(`Expected ${type}, got ${value.type} for ${value.code}`)
  return value.code
}

export function display(value, imports) {
  if (value.type === 'int' || value.type === 'bool') imports.add('strconv')
  switch (value.type) {
    case 'string': return value.code
    case 'bool': return `strconv.FormatBool(${value.code})`
    case 'int': return `strconv.Itoa(${value.code})`
    case 'optionalString': return `ssr.OrString(${value.code}, "")`
    default: throw new Error(`Cannot interpolate ${value.type}`)
  }
}

export function expression(node, scope, models) {
  const sub = child => expression(child, scope, models)
  switch (node.type) {
    case 'Identifier':
      if (scope.has(node.name)) {
        const binding = scope.get(node.name)
        binding.used = true
        return binding
      }
      throw new Error(`Unknown identifier ${node.name}`)
    case 'StringLiteral':
      return { type: 'string', code: JSON.stringify(node.value) }
    case 'BooleanLiteral':
      return { type: 'bool', code: String(node.value) }
    case 'NumericLiteral':
      if (Number.isSafeInteger(node.value)) return { type: 'int', code: String(node.value) }
      break
    case 'MemberExpression': {
      if (node.computed) break
      const { type, code } = sub(node.object)
      const key = node.property.name
      if (key === 'length') {
        if (type.startsWith('[]')) return { type: 'int', code: `len(${code})` }
        if (type === 'string') return { type: 'int', code: `ssr.StringLen(${code})` }
      }
      const fields = models.get(type)
      if (!fields || !Object.hasOwn(fields, key)) throw new Error(`Unknown field ${type}.${key}`)
      const target = code.startsWith('&') ? code.slice(1) : code
      return { type: fields[key], code: `${target}.${field(key)}` }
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
      if (['===', '!=='].includes(op) && ['int', 'bool', 'string'].includes(left.type)) {
        return { type: 'bool', code: `(${left.code} ${op.slice(0, 2)} ${expect(right, left.type)})` }
      }
      if (['<', '>', '<=', '>='].includes(op)) {
        return { type: 'bool', code: `(${expect(left, 'int')} ${op} ${expect(right, 'int')})` }
      }
      break
    }
  }
  throw new Error(`Unsupported expression: ${node.type} ${node.operator ?? ''}`.trim())
}
