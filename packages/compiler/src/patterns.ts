import { failure } from './diagnostics.js'
import { expression } from './expressions.js'
import { baseType, expect, field, goType, isArray, isRecord } from './types.js'
import { goPackages } from './go-imports.js'

type Binding = {
  type?: string
  code?: string
  ref?: Binding
  members?: Map<string, Binding>
  services?: Map<string, unknown>
  path?: string[]
}

type Declare = (target, value: Binding) => void

// A dynamic key can miss the record. A single optional Go type can
// represent the result when all possible fields share a base type.
const dynamicField = (key, members: Map<string, Binding>, env, scope): Binding => {
  const type = members.values().next().value?.type
  if (
    !type ||
    type.includes('|null') ||
    [...members.values()].some(item => !item.type || baseType(item.type) !== baseType(type) || !item.code)
  ) {
    throw failure(key, 'Use a known key for fields of different types')
  }
  const name = expect(expression(key, scope, env.models, env.imports, false, 'string'), 'string')
  const result = baseType(type) + '|undefined'
  const cases = Array.from(members, ([key, item]) => {
    const wrapped = isRecord(type) || item.type === result
    if (!wrapped) env.imports.add(goPackages.ssr)
    return `case ${JSON.stringify(key)}:return ${wrapped ? item.code : 'ssr.Some(' + item.code + ')'}`
  })
  return { type: result, code: `func() ${goType(result)} {switch ${name} { ${cases.join('\n')} }; return nil }()` }
}

// All sources use the same pattern walker. The source supplies the available
// fields, which lets ref-producing APIs retain the identity of their refs.
export const bindPattern = (pattern, source: Binding, env, scope, declare: Declare) => {
  const visit = (node, value: Binding) => {
    if (node.type === 'Identifier') {
      declare(node, value)
      return
    }
    const { type, code } = value
    if (node.type === 'AssignmentPattern') {
      if (type === 'undefined') {
        visit(node.left, expression(node.right, scope, env.models, env.imports))
        return
      }
      if (!type?.endsWith('|undefined')) {
        visit(node.left, value)
        return
      }
      const base = baseType(type)
      const fallback = expect(expression(node.right, scope, env.models, env.imports, false, base), base)
      const use = isRecord(base) ? 'v' : '*v'
      visit(node.left, {
        type: base,
        code: `func() ${goType(base)} { if v := ${code}; v != nil { return ${use} }; return ${fallback} }()`,
      })
      return
    }
    if (node.type === 'ArrayPattern' && type && isArray(type)) {
      const item = type.slice(2)
      const record = env.models.has('*' + item)
      env.imports.add(goPackages.ssr)
      node.elements.forEach((element, index) => {
        if (!element) return
        if (element.type === 'RestElement') {
          visit(element.argument, { type, code: `${code}[min(${index},len(${code})):] ` })
          return
        }
        const access = `ssr.Element(${code},${index})`
        visit(element, { type: (record ? '*' : '') + item + '|undefined', code: access })
      })
      return
    }
    if (node.type !== 'ObjectPattern') throw failure(node, 'Expected a supported binding pattern')
    const fields = env.models.get(type)
    const members = new Map(value.members)
    if (fields) {
      for (const [name, kind] of Object.entries<string>(fields)) {
        members.set(name, { type: kind, code: `(${code}).${field(name)}` })
      }
    }
    const remaining = new Map(members)
    const services = new Map(value.services)
    for (const prop of node.properties) {
      if (prop.type === 'RestElement') {
        visit(prop.argument, value.services ? { ...value, services } : { type: 'pattern', members: remaining })
        continue
      }
      let key = prop.key.value
      if (prop.key.type === 'Identifier') {
        key = prop.computed ? scope.get(prop.key.name)?.literalKey : prop.key.name
      }
      if (typeof key !== 'string') {
        if (!prop.computed || !fields || node.properties.some(field => field.type === 'RestElement')) {
          throw failure(prop, 'Use a statically known destructuring key for rest and ref bindings')
        }
        visit(prop.value, dynamicField(prop.key, members, env, scope))
        continue
      }
      const child = members.get(key) ?? env.models.bindings?.property(value, key)
      if (!child) throw failure(prop, 'Unknown destructuring field ' + key)
      remaining.delete(key)
      services.delete(key)
      visit(prop.value, child)
    }
  }
  visit(pattern, source)
}

const collectNames = (target, names: Set<string>): boolean => {
  if (!target) return true
  switch (target.type) {
    case 'Identifier':
      if (names.has(target.name)) return false
      names.add(target.name)
      return true
    case 'RestElement':
      return collectNames(target.argument, names)
    case 'AssignmentPattern':
      return collectNames(target.left, names)
    case 'ObjectPattern':
      return target.properties.every(prop => collectNames(prop.type === 'RestElement' ? prop : prop.value, names))
    case 'ArrayPattern':
      return target.elements.every(item => collectNames(item, names))
    default:
      return false
  }
}

// A declaration immediately followed by its only initialization is equivalent
// to one const pattern. Leave writes through aliases for the safety checker.
export const normalizePatternInitializers = program => {
  const visit = node => {
    if (!node || typeof node !== 'object' || !node.type) return
    if (node.type === 'BlockStatement' || node.type === 'Program') {
      const { body } = node
      for (let i = 0; i < body.length - 1; i++) {
        const decl = body[i]
        if (decl.type !== 'VariableDeclaration' || decl.kind !== 'let') continue
        const write = body[i + 1].expression
        if (
          write?.type !== 'AssignmentExpression' ||
          write.operator !== '=' ||
          !['ArrayPattern', 'ObjectPattern'].includes(write.left.type)
        )
          continue
        const names = new Set<string>()
        if (!collectNames(write.left, names) || names.size !== decl.declarations.length) continue
        if (!decl.declarations.every(item => !item.init && item.id.type === 'Identifier' && names.has(item.id.name)))
          continue
        const item = { ...decl.declarations[0], id: write.left, init: write.right }
        body.splice(i, 2, { ...decl, kind: 'const', declarations: [item], end: body[i + 1].end })
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) child.forEach(visit)
      else if (child && typeof child === 'object' && 'type' in child) visit(child)
    }
  }
  visit(program)
}
