import { failure } from './diagnostics.js'
import { expression } from './expressions.js'
import { bindPattern, localOperations } from './patterns.js'
import { expect, isLiteral, type TypedValue } from './types.js'

type LocalOptions = {
  scope: Map<any, any>
  fresh: () => string
  resolve: (node) => string
  evaluate?: (node, hint?: string) => TypedValue
  publish?: (name: string, value: TypedValue) => void
}

export const localWrite = (statement, env, options: LocalOptions): string | undefined => {
  const declaration = statement.type === 'VariableDeclaration' && statement.kind === 'let'
  const write = statement.type === 'ExpressionStatement' && statement.expression
  if (!declaration && write?.type !== 'AssignmentExpression') return

  if (!declaration && localOperations.get(write) !== '') {
    throw failure(write, 'Only reassign local bindings within the owning task')
  }
  const { scope, fresh, resolve, publish } = options
  const evaluate = options.evaluate ?? ((node, hint) => expression(node, scope, env.models, env.imports, false, hint))
  const lines: string[] = []
  const snapshot = (value: TypedValue) => {
    const code = fresh()
    const type = value.type === 'int' ? 'float64' : value.type
    lines.push(code + ' := ' + expect(value, type), '_ = ' + code)
    return { type, code }
  }
  const assign = (id, value) => {
    if (declaration) {
      if (isLiteral(value.type) || value.type === 'function' || value.type === 'void') {
        throw failure(id, 'Use an initialized local data value with a known type')
      }
      const local = { ...snapshot(value), writable: true }
      scope.set(id.name, local)
      publish?.(id.name, local)
      return
    }

    const binding = scope.get(id.name)
    if (!binding?.writable) throw failure(id, 'Only an initialized local let binding can be reassigned')
    lines.push(binding.code + ' = ' + expect(value, binding.type))
    scope.delete(binding)
    binding.fields = undefined
  }

  const bind = (id, init) => {
    if (!init) throw failure(id, 'Initialize each local before rebinding it')
    if (id.type === 'Identifier') {
      const annotation = id.typeAnnotation?.typeAnnotation
      const type = declaration ? annotation && resolve(annotation) : scope.get(id.name)?.type
      const value = evaluate(init, type)
      assign(id, type ? { type, code: expect(value, type) } : value)
      return
    }

    // A literal tuple can contain different types. Capture all its elements
    // before assigning the first target, then evaluate defaults left to right.
    if (
      id.type === 'ArrayPattern' &&
      init.type === 'ArrayExpression' &&
      !init.elements.some(item => !item || item.type === 'SpreadElement') &&
      !id.elements.some(item => item?.type === 'RestElement')
    ) {
      const items = init.elements.map(item => {
        const value = evaluate(item)
        return isLiteral(value.type) ? value : snapshot(value)
      })
      id.elements.forEach((element, index) => {
        if (element) bindPattern(element, items[index] ?? { type: 'undefined', code: 'nil' }, env, scope, assign)
      })
      return
    }

    bindPattern(id, snapshot(evaluate(init)), env, scope, assign, { prefix: fresh(), lines })
  }

  if (declaration) {
    for (const item of statement.declarations) bind(item.id, item.init)
  } else {
    bind(write.left, write.right)
  }
  return lines.join('\n')
}
