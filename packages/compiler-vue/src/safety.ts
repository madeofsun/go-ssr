import { failure } from './diagnostics.js'

// Inspect the write itself, even in an unused helper. A mutable parameter
// can alias a readonly property, and a spread can retain nested references.
// The typed lowering pass still has to resolve and approve every call.
const mutators = new Set([
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
  'add',
  'clear',
  'delete',
  'set',
  'assign',
  'defineProperty',
  'defineProperties',
  'deleteProperty',
  'setPrototypeOf',
  'freeze',
  'seal',
  'preventExtensions',
])

export const checkSharedOperation = (node, location, initializers) => {
  const { type, operator, callee } = node
  if (type === 'VariableDeclaration' && node.kind !== 'const') {
    throw failure(
      location,
      'Shared bindings must be immutable.',
      'Use const and return the updated value from a helper or task.',
    )
  }

  if (
    type === 'AssignmentExpression' ||
    type === 'UpdateExpression' ||
    (type === 'UnaryExpression' && operator === 'delete')
  ) {
    if (initializers.has(node)) return
    throw failure(
      location,
      'Shared data is read-only. This write can affect another task through an alias.',
      'Return a new value. When changing a nested field, copy each record along the path.',
    )
  }
  if (type !== 'CallExpression' && type !== 'OptionalCallExpression') return
  if (['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask'].includes(callee.name)) {
    throw failure(
      location,
      'Raw timers and detached callbacks bypass routine cancellation.',
      'Use await Routine.sleep(ms) or await Routine.withTimeout(ms, async () => ...).',
    )
  }

  if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return
  const method = callee.computed ? callee.property.value : callee.property.name
  if (callee.object.name === 'Promise' || ['then', 'catch', 'finally'].includes(method)) {
    throw failure(
      location,
      'Raw Promise helpers bypass routine cancellation.',
      'Use await and try/catch/finally. Use Routine.parallel for independent tasks.',
    )
  }
  if (mutators.has(method)) {
    throw failure(
      location,
      `Shared data is read-only. ${method}() can mutate data used by another task.`,
      'Build a new record or array with spread, or move editing into client-only code.',
    )
  }
  if (callee.computed || ['bind', 'call', 'apply'].includes(method)) {
    throw failure(
      location,
      'Cannot verify the effects of an indirect method call.',
      'Call a named shared helper directly so the compiler can check its body.',
    )
  }
}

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

// A boundary gets one private flag, declared immediately before the hook.
// The server can then evaluate the fallback with the flag already set,
// just as the browser does when it receives a failed hydration frame.
const captureParts = (call, previous, apis) => {
  const callback = call.arguments[0]
  const body = callback?.body?.body
  const write = body?.[0]?.expression
  const left = write?.left
  if (
    call.arguments.length !== 1 ||
    callback?.type !== 'ArrowFunctionExpression' ||
    callback.async ||
    callback.params.length ||
    body?.length !== 2 ||
    write?.type !== 'AssignmentExpression' ||
    write.operator !== '=' ||
    left.type !== 'MemberExpression' ||
    left.computed ||
    left.property.name !== 'value' ||
    left.object.type !== 'Identifier' ||
    write.right.type !== 'BooleanLiteral' ||
    !write.right.value ||
    body[1].type !== 'ReturnStatement' ||
    body[1].argument?.value !== false
  ) {
    throw failure(call, 'Expected onErrorCaptured(() => { failed.value = true; return false })')
  }

  const decl = previous?.declarations?.[0]
  const init = decl?.init
  if (
    previous?.kind !== 'const' ||
    previous.declarations.length !== 1 ||
    decl.id.name !== left.object.name ||
    init?.type !== 'CallExpression' ||
    apis.get(init.callee.name) !== 'ref' ||
    init.arguments.length !== 1 ||
    init.arguments[0].value !== false
  ) {
    throw failure(
      write,
      'Declare the capture flag with const ' + left.object.name + ' = ref(false) immediately before the hook',
    )
  }
  return { call, callback, write, name: left.object.name }
}

export const setupEffects = statements => {
  const apis = new Map()
  const empty = new Set()
  const initializers = new Set()
  let capture, awaited
  for (const [i, stmt] of statements.entries()) {
    if (stmt.type === 'ImportDeclaration' && stmt.source.value === 'vue' && stmt.importKind !== 'type') {
      for (const spec of stmt.specifiers) {
        if (spec.importKind !== 'type') apis.set(spec.local.name, spec.imported?.name)
      }
    }

    if (stmt.type === 'VariableDeclaration' && stmt.kind === 'const' && stmt.declarations.length === 1) {
      const { id, init } = stmt.declarations[0]
      if (init?.type === 'AwaitExpression') awaited = init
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
      if (capture) throw failure(call, 'Use one onErrorCaptured boundary per component')
      capture = captureParts(call, statements[i - 1], apis)
      initializers.add(capture.write)
      continue
    }
    if (call?.type !== 'CallExpression' || apis.get(call.callee.name) !== 'watch') continue
    const { write } = watchParts(call)
    if (!empty.delete(write.left.object.name)) {
      throw failure(write, 'Watch must initialize an unread, undefined ref exactly once')
    }
    initializers.add(write)
  }

  if (capture && awaited) {
    throw failure(awaited, 'A component cannot catch its own async setup. Move the await into a child component.')
  }
  return { initializers, capture }
}
