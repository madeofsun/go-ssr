import { localOperations } from './patterns.js'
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

export const checkSharedOperation = (node, location, initializers?) => {
  if (node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
    throw failure(location, 'Classes are forbidden in shared Go code. Use a record type and separate functions.')
  }
  if (node.type === 'NewExpression') {
    throw failure(
      location,
      'Constructor calls are unsupported in shared Go code. Use a record literal or a paired helper.',
    )
  }

  const conflict = localOperations.get(node)
  if (conflict === '') return
  if (conflict) {
    throw failure(
      location,
      'Cannot reassign captured binding ' + conflict + ' from a callback that may run in another task.',
      'Return the new value and rebind it after the task joins.',
    )
  }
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
    if (initializers?.has(node)) return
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
