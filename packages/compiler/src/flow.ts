import { baseType, expect, isArray, isOptional, isRecord } from './types.js'

// Identify a field by its owner binding, never by its spelling or emitted Go.
// A shadowing parameter or a second call gets a distinct owner. A narrowed
// record and its original pointer share the same fields.
export const member = (owner, key, type, code) => {
  const root = owner.original ?? owner
  root.fields ??= new Map()
  if (!root.fields.has(key)) root.fields.set(key, { type, code, writable: root.writable })
  return root.fields.get(key)
}

const presentCode = (type: string, code: string) => {
  if (isRecord(type)) return code
  // Parenthesize the slice dereference before a v-for index is appended.
  return isArray(type) ? `(*${code})` : '*' + code
}

// Scope maps names to declarations. A branch additionally maps individual
// declarations to their present form, without modifying its parent's scope.
export const branch = (scope, present) => {
  if (!present?.length) return scope
  const inner = new Map(scope)
  for (const original of present) {
    const type = baseType(original.type)
    const code = presentCode(type, original.code)
    inner.set(original, { type, code, original })
  }

  return inner
}

export const presence = (value, positive) => {
  const original = value.original ?? value
  const code = `(${original.code} ${positive ? '!=' : '=='} nil)`
  return { type: 'bool', code, [positive ? 'yes' : 'no']: [original] }
}

export const predicate = value => {
  const type = (value.original ?? value).type
  if (value.type === 'string|undefined') {
    return { type: 'bool', code: `(${value.code} != nil && *${value.code} != "")`, yes: [value] }
  }
  if (isOptional(type) && (isRecord(type) || isArray(baseType(type)))) {
    return presence(value, true)
  }

  expect(value, 'bool')
  return value
}

// The RHS runs on only one path. For the other outcome keep only facts
// guaranteed whether the expression short-circuited or evaluated both sides.
export const logical = (left, op, right) => {
  const both = op === '&&' ? 'yes' : 'no'
  const either = op === '&&' ? 'no' : 'yes'
  const all = [...new Set([...(left[both] ?? []), ...(right[both] ?? [])])]
  const common = left[either]?.filter(binding => right[either]?.includes(binding))
  return { type: 'bool', code: `(${left.code} ${op} ${right.code})`, [both]: all, [either]: common }
}

// A saved boolean describes the value before the next write. Only retain
// its narrowing proof for bindings whose identity is stable.
export const stableFacts = facts => facts?.filter(binding => !binding.writable)

// A joined callback or conditional branch can rebind a captured local.
export const forgetMutableFacts = scope => {
  for (const binding of scope.keys()) {
    if (binding.writable) scope.delete(binding)
  }
}
