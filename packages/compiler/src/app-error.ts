import { expression } from './expressions.js'
import { check } from './functions.js'
import { goPackages } from './go-imports.js'
import { expect } from './types.js'

export const errorModule = '@go-ssr/runtime/errors'

export const importError = (node, env) => {
  if (node.type !== 'ImportDeclaration' || node.source.value !== errorModule) return false

  const [spec] = node.specifiers
  check(
    node.specifiers.length === 1 &&
      spec.type === 'ImportSpecifier' &&
      spec.imported.name === 'createError' &&
      node.importKind !== 'type' &&
      spec.importKind !== 'type',
    'Import createError by name',
    node,
  )
  env.scope.set(spec.local.name, { type: 'createError' })
  return true
}

export const applicationError = (node, scope, env) => {
  if (
    node.type !== 'CallExpression' ||
    node.callee.type !== 'Identifier' ||
    scope.get(node.callee.name)?.type !== 'createError'
  )
    return

  const [fields] = node.arguments
  const hint = 'Use createError({ statusCode: 403, statusMessage: "Forbidden" }) with public fields only'
  check(
    !node.typeParameters &&
      node.arguments.length === 1 &&
      fields.type === 'ObjectExpression' &&
      fields.properties.length === 2 &&
      fields.properties.every(p => p.type === 'ObjectProperty' && !p.computed),
    hint,
    node,
  )
  const code = fields.properties.find(p => p.key.name === 'statusCode')?.value
  const message = fields.properties.find(p => p.key.name === 'statusMessage')?.value
  check(
    code?.type === 'NumericLiteral' &&
      Number.isInteger(code.value) &&
      code.value >= 400 &&
      code.value <= 599 &&
      message,
    hint,
    node,
  )

  const text = expect(expression(message, scope, env.models, env.imports, false, 'string'), 'string')
  env.imports.add(goPackages.apperror)
  return `apperror.New(${code.value}, ${text})`
}
