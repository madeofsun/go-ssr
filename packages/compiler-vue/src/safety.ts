import { failure } from '@go-ssr/compiler/core'

// Check the callback shape before permitting a single write in setup.
export const watchParts = call => {
  const [source, callback, options] = call.arguments
  const option = options?.properties?.[0]
  if (
    call.arguments.length !== 3 ||
    options.type !== 'ObjectExpression' ||
    options.properties.length !== 1 ||
    option.type !== 'ObjectProperty' ||
    option.computed ||
    (option.key.name ?? option.key.value) !== 'immediate' ||
    option.value.value !== true
  ) {
    throw failure(call, 'Only watch(source, callback, { immediate: true }) is supported')
  }

  if (
    callback.type !== 'ArrowFunctionExpression' ||
    callback.async ||
    callback.params.length > 1 ||
    callback.params.some(p => p.type !== 'Identifier')
  ) {
    throw failure(callback, 'Expected a synchronous watch callback with at most one parameter')
  }

  const body = callback.body
  const write = body.type === 'BlockStatement' && body.body.length === 1 ? body.body[0].expression : body
  const target = write?.left
  if (
    write?.type !== 'AssignmentExpression' ||
    write.operator !== '=' ||
    target.type !== 'MemberExpression' ||
    target.computed ||
    target.property.name !== 'value' ||
    target.object.type !== 'Identifier' ||
    target.object.name === callback.params[0]?.name
  ) {
    throw failure(callback, 'An immediate watcher must assign one ref.value')
  }

  return { source, callback, write }
}

export const setupEffects = statements => {
  const apis = new Map()
  const empty = new Set()
  const initializers = new Set()

  for (const stmt of statements) {
    if (stmt.type === 'ImportDeclaration' && stmt.source.value === 'vue' && stmt.importKind !== 'type') {
      for (const spec of stmt.specifiers) {
        if (spec.importKind !== 'type') apis.set(spec.local.name, spec.imported?.name)
      }
    }

    if (stmt.type === 'VariableDeclaration' && stmt.kind === 'const' && stmt.declarations.length === 1) {
      const { id, init } = stmt.declarations[0]
      if (
        id.type === 'Identifier' &&
        init?.type === 'CallExpression' &&
        apis.get(init.callee.name) === 'ref' &&
        init.typeParameters?.params.length === 1 &&
        (!init.arguments.length || (init.arguments.length === 1 && init.arguments[0].name === 'undefined'))
      ) {
        empty.add(id.name)
      }
    }

    const call = stmt.expression
    if (call?.type === 'CallExpression' && apis.get(call.callee.name) === 'onErrorCaptured') {
      throw failure(
        call,
        'Use <ErrorBoundary> for local recovery in shared components.',
        'Move the affected subtree into the default slot and render recovery UI in #fallback.',
      )
    }
    if (call?.type !== 'CallExpression' || apis.get(call.callee.name) !== 'watch') continue
    const { write } = watchParts(call)
    if (!empty.delete(write.left.object.name)) {
      throw failure(write, 'Watch must initialize an unread, undefined ref exactly once')
    }
    initializers.add(write)
  }

  return initializers
}
