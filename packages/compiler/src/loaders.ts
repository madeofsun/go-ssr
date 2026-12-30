import { localWrite } from './locals.js'
import { bindPattern } from './patterns.js'
import { applicationError } from './app-error.js'
import { goPackages } from './go-imports.js'
import { callArguments, condition, contextAccess, errorCode, expression, isAsyncRoutineMethod } from './expressions.js'
import { branch, stableFacts, forgetMutableFacts } from './flow.js'
import { failure, located } from './diagnostics.js'
import { convertRecords } from './spread.js'
import {
  type ExpressionResult,
  allows,
  baseType,
  expect,
  field,
  goType,
  isLiteral,
  isRoutineResult,
  resultValue,
  routineResult,
  union,
} from './types.js'

type Binding = {
  type: string
  code?: string
  captured?: Binding
}

export const requireNode: (ok: unknown, node, message: string, hint?: string) => asserts ok = (
  ok,
  node,
  message,
  hint,
) => {
  if (!ok) throw failure(node, message, hint)
}

// A context is a lexical capability, never a serializable value. Only a
// direct .cancelled read (possibly through a const binding) is exposed.
const contextRead = (node, scope, env) => {
  if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return false
  const { object, property, computed } = node.callee
  if (object.type !== 'Identifier' || scope.get(object.name)?.type !== 'routine' || property.name !== 'CTX') {
    return false
  }
  requireNode(!computed && !node.arguments.length && !node.typeParameters, node, 'Use Routine.CTX() without arguments')
  env.edits?.context(node)
  return true
}

const resultType = (fn, resolve) => {
  const annotation = fn.returnType?.typeAnnotation
  if (!annotation) return
  const types = annotation.typeParameters?.params
  requireNode(
    annotation.typeName?.name === 'Promise' && types?.length === 1,
    annotation,
    'Expected an async return type of Promise<T>',
  )
  return types[0].type === 'TSVoidKeyword' ? 'void' : resolve(types[0])
}

const routineMethod = (call, scope) => {
  const fn = call.callee
  if (
    call.type === 'CallExpression' &&
    fn.type === 'MemberExpression' &&
    !fn.computed &&
    fn.object.type === 'Identifier' &&
    scope.get(fn.object.name)?.type === 'routine'
  ) {
    return fn.property.name
  }
}

// A concise async arrow can also return a synchronous helper's value.
// Only synthesize await for calls known to return a promise.
const needsImplicitAwait = (call, bindings, method) => {
  if (call?.type !== 'CallExpression') return false
  const operation = routineMethod(call, bindings)
  if (method === 'parallel') return operation === 'result'
  if (method !== 'result') return false
  const fn = call.callee
  return isAsyncRoutineMethod(operation) || (fn.type === 'Identifier' && bindings.get(fn.name)?.type === 'async')
}

const maxTimerMs = 2 ** 31 - 1

const milliseconds = (node, bindings, env) => {
  let literal
  if (node.type === 'NumericLiteral') literal = node.value
  if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral') {
    literal = -node.argument.value
  }
  requireNode(
    literal === undefined || (Number.isInteger(literal) && literal >= 0 && literal <= maxTimerMs),
    node,
    `Expected integer milliseconds from 0 to ${maxTimerMs}`,
  )
  const value = expression(node, bindings, env.models, env.imports, false, 'float64')
  requireNode(
    value.type === 'int' || value.type === 'float64',
    node,
    'Expected a number of milliseconds',
    `Pass a whole number from 0 to ${maxTimerMs}.`,
  )
  return expect(value, 'float64')
}

export type AsyncBinding = {
  type: 'async'
  query?: boolean
  code: string
  params: string[]
  result: string
}

type CompiledBody = {
  body: string
  result: string
}

export const compileLoader = (
  decl,
  fn,
  name: string,
  code: string,
  env,
  resolve: (type: unknown) => string,
): AsyncBinding => {
  requireNode(!fn.generator && !fn.typeParameters, fn, 'Use a non-generic async function')
  const scope = new Map(env.scope)
  if (env.routine) scope.set(env.routine, { type: 'routine' })
  const params: string[] = []
  const args = ['ctx context.Context', 'client *data.Client']

  for (const param of fn.params) {
    requireNode(
      param.type === 'Identifier' && !param.optional && param.typeAnnotation,
      param,
      'Expected a required typed loader parameter',
    )
    const type = resolve(param.typeAnnotation.typeAnnotation)
    const arg = 'arg' + field(param.name)
    requireNode(!args.some(a => a.startsWith(arg + ' ')), param, 'Duplicate Go parameter ' + arg)
    scope.set(param.name, { type, code: arg })
    params.push(type)
    args.push(`${arg} ${goType(type)}`)
  }

  env.imports.add('context')
  env.imports.add(goPackages.data)
  env.edits?.loader(decl, fn, name)
  let next = 0
  const { result, body } = compileBody(fn, scope, env, resolve, () => next++)
  const output = result === 'void' ? 'error' : `(${goType(result)}, error)`
  env.declarations.push(`func ${code}(${args.join(', ')}) ${output} {\n${body}\n}`)
  return { type: 'async', code, params, result }
}

// Task bodies use the same control flow as loaders. Share the name supply
// so nested tasks can capture outer locals without accidentally shadowing them.
export const compileBody = (fn, scope, env, resolve, fresh: () => number, slot?, control?): CompiledBody => {
  env.imports.add(goPackages.routine)
  let needsServices = false
  scope.set('$renderContext', {
    use(node) {
      needsServices = true
      env.edits?.loaderService(node)
    },
  })

  const lines: (string | (() => string))[] = []
  const resolveLocal = (node): string => {
    if (env.resultType && node.type === 'TSTypeReference' && node.typeName.name === env.resultType) {
      const args = node.typeParameters?.params
      requireNode(args?.length === 1, node, 'Expected RoutineResult<T>')
      return routineResult(args[0].type === 'TSVoidKeyword' ? 'void' : resolveLocal(args[0]))
    }
    return resolve(node)
  }
  const declared = control?.result ?? resultType(fn, resolveLocal) ?? slot?.type
  let result = declared
  let current = fn

  // A protected block can fall through, return from the loader or propagate
  // an error. The extra boolean distinguishes fallthrough from returning a
  // zero value (including null). Emit the tuples after inferring the result.
  const completion = (inner, value, err, returned) => {
    if (!inner && slot) {
      if (!returned) return 'return ' + err
      const rhs = slot.type ? expect({ type: result, code: value }, slot.type) : value
      return `${slot.code} = ${rhs}\nreturn routine.Err(ctx)`
    }

    const zero = { string: '""', float64: '0', bool: 'false' }[result] ?? 'nil'
    const fields = result === 'void' ? [] : [value ?? zero]
    if (inner) fields.push(String(returned))
    fields.push(err)
    return 'return ' + fields.join(', ')
  }

  const fail = (inner, error = 'err') => completion(inner, null, error, false)
  const checkCancelled = inner => `if err := routine.Err(ctx); err != nil { ${fail(inner)} }`
  lines.push(() => checkCancelled(false))

  const callback = (task, bindings, method, slot, direct = false) => {
    const implicitAwait = needsImplicitAwait(task.body, bindings, method)
    requireNode(
      task.type === 'ArrowFunctionExpression' &&
        (task.async || implicitAwait) &&
        !task.params.length &&
        !task.typeParameters,
      task,
      `Routine.${method} requires an async arrow callback with no parameters.`,
      'Use async () => await load(...). The compiler injects the child context.',
    )
    if (!direct) env.edits?.task(task, method)
    if (implicitAwait) task = { ...task, body: { type: 'AwaitExpression', argument: task.body } }
    const child = new Map<string, Binding>(bindings)
    if (method !== 'result') {
      for (const [id, binding] of child) {
        if (binding.captured) child.set(id, binding.captured)
        if (binding.type === 'context') child.set(id, { type: 'outerContext' })
      }
    }

    const { result, body } = compileBody(task, child, env, resolve, fresh, slot)
    return { result, code: `func(ctx context.Context) error {\n${body}\n}` }
  }

  const captureResult = (call, hint, bindings, inner) => {
    const [arg] = call.arguments
    const direct = arg?.type === 'CallExpression'
    requireNode(
      !call.typeParameters && call.arguments.length === 1 && (direct || arg.type === 'ArrowFunctionExpression'),
      call,
      'Use await Routine.result(load(...)) or a zero-argument loader callback',
    )
    requireNode(!hint || isRoutineResult(hint), call, 'Expected RoutineResult<T>')
    env.edits?.operation(call, direct)

    // Reuse ordinary await validation and error propagation inside a local
    // function. A nested failure ends this operation, never its caller.
    const task = direct ? { type: 'ArrowFunctionExpression', params: [], body: arg } : arg
    const local = 'outcome' + fresh()
    const slot = { code: local + '.Value', type: hint && resultValue(hint) }
    const child = callback(task, bindings, 'result', slot, direct)
    // A callback may declare a narrower payload. Validate even when it
    // always throws and therefore never emits a slot assignment.
    if (slot.type) expect({ type: child.result, code: 'result.value' }, slot.type)
    const type = hint ?? routineResult(child.result)
    lines.push(`${local} := &${goType(type).slice(1)}{}`)
    lines.push(`${local}.Err = ${child.code}(ctx)`)
    lines.push(() => checkCancelled(inner))
    lines.push(`${local}.OK = ${local}.Err == nil`)
    return { type, code: local }
  }

  const timer = (call, method, hint, bindings, inner, discard) => {
    const timeout = method === 'withTimeout'
    requireNode(
      !call.typeParameters && call.arguments.length === (timeout ? 2 : 1),
      call,
      timeout ? 'Use Routine.withTimeout(ms, async () => ...)' : 'Use Routine.sleep(ms)',
    )
    const [delay, task] = call.arguments
    const ms = milliseconds(delay, bindings, env)
    env.edits?.operation(call)

    if (!timeout) {
      lines.push(() => `if err := routine.Sleep(ctx, ${ms}); err != nil { ${fail(inner)} }`)
      return { type: 'void', code: '' }
    }

    const slot = { code: discard ? '_' : 'value' + fresh(), type: hint }
    const child = callback(task, bindings, method, slot)
    const type = discard ? 'void' : (hint ?? child.result)
    requireNode(
      discard || (type === 'void') === (child.result === 'void'),
      task,
      'Expected the timeout callback to return a matching result',
    )
    if (type !== 'void') lines.push(`var ${slot.code} ${goType(type)}`)
    lines.push(() => `if err := routine.WithTimeout(ctx, ${ms}, ${child.code}); err != nil { ${fail(inner)} }`)
    return { type, code: slot.code }
  }

  const parallel = (call, hint, bindings, inner, discard) => {
    const [tasks] = call.arguments
    requireNode(
      !call.typeParameters &&
        call.arguments.length === 1 &&
        tasks.type === 'ObjectExpression' &&
        tasks.properties.length,
      call,
      'Pass a non-empty object of named async callbacks to Routine.parallel',
    )
    const target = hint && baseType(hint)
    const fields: Record<string, string> | undefined = env.models.get(target)
    requireNode(!hint || fields, call, 'Routine.parallel returns a record. Use a named type or infer the result')
    env.edits?.operation(call)
    const group = 'group' + fresh()
    const shape = Object.create(null)
    const names = new Set()
    const callbacks: string[] = []

    for (const prop of tasks.properties) {
      requireNode(
        prop.type === 'ObjectProperty' && !prop.computed,
        prop,
        'Use static task names in Routine.parallel without spreads or computed keys',
      )
      const key = prop.key.name ?? prop.key.value
      const name = field(key)
      requireNode(
        !names.has(name),
        prop.key,
        'Duplicate parallel task or conflicting Go field ' + key,
        'Use distinct task names that stay distinct when capitalized in Go.',
      )
      names.add(name)
      requireNode(!fields || Object.hasOwn(fields, key), prop, 'Unknown parallel result ' + key)
      const task = prop.value
      // Only this callback can write its slot. The group is invisible to
      // all source expressions until every callback has finished.
      const slot = { code: discard ? '_' : group + '.' + name, type: fields?.[key] }
      const { result, code } = callback(task, bindings, 'parallel', slot)
      requireNode(
        discard || result !== 'void',
        task,
        'Use a standalone await Routine.parallel({...}) for tasks returning void',
      )
      shape[key] = result
      callbacks.push(code)
    }

    for (const [key, type] of Object.entries(fields ?? {})) {
      requireNode(Object.hasOwn(shape, key) || allows(type, 'undefined'), call, 'Missing parallel result ' + key)
    }

    const type = discard ? 'void' : (target ?? env.models.infer(shape))
    if (!discard) lines.push(`${group} := &${type.slice(1)}{}`)
    lines.push(() => `if err := routine.Parallel(ctx,\n${callbacks.join(',\n')},\n); err != nil { ${fail(inner)} }`)
    return { type, code: group }
  }

  const evaluate = (node, hint, bindings, inner, discard = false): ExpressionResult => {
    current = node
    if (node.type !== 'AwaitExpression') {
      return expression(node, bindings, env.models, env.imports, false, hint)
    }

    const call = node.argument
    const operation = control?.awaitCall?.(call, bindings)
    if (operation) {
      const local = 'value' + fresh()
      lines.push(() => checkCancelled(inner))
      lines.push(
        () => `${local}, err := ${operation.code}\nif err := routine.Check(ctx, err); err != nil { ${fail(inner)} }`,
      )
      return { type: operation.type, code: local }
    }
    const method = routineMethod(call, bindings)
    if (method === 'result') return captureResult(call, hint, bindings, inner)
    if (method === 'parallel') return parallel(call, hint, bindings, inner, discard)
    if (method === 'sleep' || method === 'withTimeout') return timer(call, method, hint, bindings, inner, discard)
    const service = env.models.bindings?.asyncService?.(call.callee, bindings)
    const target = service ?? (call.callee?.type === 'Identifier' && bindings.get(call.callee.name))
    requireNode(
      call.type === 'CallExpression' &&
        target?.type === 'async' &&
        !call.typeParameters &&
        !call.callee.extra?.parenthesized,
      node,
      'Await a previously declared query or async loader call directly',
      'Declare the loader above its caller in the same *.go.ts file and use await load(...).',
    )
    if (!service)
      requireNode(
        target.params.length === call.arguments.length,
        call,
        `Expected ${target.params.length} argument(s) to ${call.callee.name}. Context is supplied automatically`,
      )
    const inputs = callArguments(
      target,
      call.arguments,
      (arg, type) => expression(arg, bindings, env.models, env.imports, false, type),
      env.imports,
    )
    if (service) {
      env.imports.add(goPackages.ssr)
      env.edits?.injectedCall(call)
    } else {
      env.edits?.call(call)
    }
    const args = target.query ? inputs.map(input => '*' + input) : inputs
    const context = service ? ['ctx'] : ['ctx', 'client']
    const invoke = `${target.code}(${[...context, ...args].join(', ')})`
    const type = target.result
    const local = 'value' + fresh()
    if (type === 'void') {
      lines.push(() => `if err := routine.Check(ctx, ${invoke}); err != nil { ${fail(inner)} }`)
    } else {
      lines.push(() => `${local}, err := ${invoke}\nif err := routine.Check(ctx, err); err != nil { ${fail(inner)} }`)
    }

    const result = convertRecords({ type, code: local }, hint, env.models)
    if (result.code === local) return result
    const converted = 'value' + fresh()
    lines.push(`${converted} := ${result.code}`)
    return { type: result.type, code: converted }
  }

  const finish = (node, bindings, inner) => {
    if (control) {
      const code = control.finish(node, bindings, inner, evaluate)
      lines.push(() => success(inner, code))
      return
    }

    const value = node ? evaluate(node, declared, bindings, inner) : { type: 'void', code: '' }
    const type = value.type === 'int' ? 'float64' : value.type
    requireNode(type !== 'function', current, 'Expected a typed async data result')
    result ??= type
    requireNode((result === 'void') === (type === 'void'), current, 'Expected a matching Promise<void> result')
    if (!declared && type !== result) result = union([result, type])
    const location = current
    lines.push(() => {
      let code
      try {
        if (result !== 'void') code = expect(value, result)
      } catch (error) {
        throw located(error, location)
      }

      return success(inner, code)
    })
  }

  const success = (inner, code) => {
    // Protected blocks keep their pending value until finally has run.
    if (inner) return completion(true, code, 'nil', true)
    if (result === 'void') return 'return routine.Err(ctx)'
    if (slot) return completion(false, code, 'nil', true)
    return `return routine.Finish[${goType(result)}](ctx, ${code})`
  }

  const attempt = (stmt, bindings, inner, cleanup) => {
    const index = fresh()
    const value = 'result' + index
    const done = 'returned' + index
    const error = 'failure' + index
    let exits
    const assign = (block, locals, op) => {
      lines.push(() => {
        const names = [result === 'void' ? null : value, exits ? '_' : done, error].filter(Boolean)
        const output = result === 'void' ? '' : goType(result) + ', '
        return `${names.join(', ')} ${op} func() (${output}bool, error) {`
      })
      const terminal = statements(block.body, locals, true, cleanup)
      if (!terminal) lines.push(() => completion(true, null, 'nil', false))
      lines.push('}()')
      return terminal
    }
    const alwaysReturns = assign(stmt.block, bindings, ':=')
    exits = alwaysReturns

    if (stmt.handler) {
      const { param, body } = stmt.handler
      const caught = new Map<string, Binding>(bindings)
      if (param) {
        requireNode(
          param.type === 'Identifier' &&
            (!param.typeAnnotation || param.typeAnnotation.typeAnnotation.type === 'TSUnknownKeyword'),
          param,
          'Use catch, catch (error) or catch (error: unknown)',
        )
        caught.set(param.name, { type: 'caught', code: error })
      }

      env.edits?.catchBlock(body)
      lines.push(`if ${error} != nil && routine.Err(ctx) == nil {`)
      const handled = assign(body, caught, '=')
      exits = alwaysReturns && handled
      lines.push('}')
    }

    // Both closures have finished, but their outcome is still pending.
    // Run cleanup once here, including when execution continues after try.
    if (stmt.finalizer) {
      lines.push('{')
      statements(stmt.finalizer.body, bindings, inner, true)
      lines.push('}')
    }

    if (!cleanup) lines.push(() => checkCancelled(inner))
    lines.push(() => `if ${error} != nil { ${fail(inner, error)} }`)
    lines.push(() => (exits ? success(inner, value) : `if ${done} { ${success(inner, value)} }`))
    return exits
  }

  const statements = (body, outer, inner, cleanup = false) => {
    let scope = new Map(outer) as Map<string, Binding> & Map<typeof contextAccess, (node: object) => boolean>
    scope.set(contextAccess, node => contextRead(node, scope, env))
    let exits = false

    for (const stmt of body) {
      requireNode(!exits, stmt, 'Unreachable statement after return or throw')
      current = stmt
      if (cleanup) {
        requireNode(
          stmt.type !== 'ReturnStatement' && stmt.type !== 'ThrowStatement',
          stmt,
          'Do not return or throw from finally. This would replace the pending result or error.',
          'Return in try or catch and keep finally for synchronous cleanup.',
        )
        const value = stmt.type === 'VariableDeclaration' ? stmt.declarations[0].init : stmt.expression
        requireNode(
          value?.type !== 'AwaitExpression',
          value,
          'Cannot await in finally.',
          'Await the operation in try or catch and keep finally for synchronous cleanup.',
        )
      }

      if (
        stmt.type === 'TryStatement' ||
        stmt.type === 'IfStatement' ||
        stmt.type === 'VariableDeclaration' ||
        stmt.type === 'ExpressionStatement'
      ) {
        forgetMutableFacts(scope)
      }
      const write = localWrite(stmt, env, {
        scope,
        fresh: () => 'mutable' + fresh(),
        resolve: resolveLocal,
        evaluate: (node, hint) => {
          requireNode(!cleanup || node.type !== 'AwaitExpression', node, 'Cannot await in finally.')
          return evaluate(node, hint, scope, inner)
        },
      })
      if (write !== undefined) {
        lines.push(write)
        continue
      }

      if (stmt.type === 'VariableDeclaration') {
        const [item] = stmt.declarations
        requireNode(
          stmt.kind === 'const' && stmt.declarations.length === 1 && item.init,
          stmt,
          'Use one initialized const per loader statement',
        )

        if (item.id.type === 'ObjectPattern' || item.id.type === 'ArrayPattern') {
          const hint = item.id.typeAnnotation && resolveLocal(item.id.typeAnnotation.typeAnnotation)
          const value = evaluate(item.init, hint, scope, inner)
          const type = hint ?? value.type
          const prefix = 'pattern' + fresh()
          const declarations = [`${prefix} := ${expect(value, type)}`, `_ = ${prefix}`]
          bindPattern(
            item.id,
            { type, code: prefix },
            env,
            scope,
            (target, binding) => {
              requireNode(!scope.has(target.name), target, 'Use a distinct local name in a loader')
              requireNode(binding.type && binding.code, target, 'Destructure a typed data value')
              scope.set(target.name, { type: binding.type, code: binding.code })
            },
            { prefix, lines: declarations },
          )
          lines.push(...declarations)
          continue
        }

        requireNode(item.id.type === 'Identifier', item.id, 'Use a named const in a loader')
        const id = item.id.name
        requireNode(!scope.has(id), item, 'Use a distinct local name in a loader')
        if (env.declareLocal?.(item, scope, lines, !!control)) continue

        const hint = item.id.typeAnnotation && resolveLocal(item.id.typeAnnotation.typeAnnotation)
        if (contextRead(item.init, scope, env)) {
          requireNode(!hint, item, 'Let TypeScript infer the routine context')
          scope.set(id, { type: 'context' })
          continue
        }

        const value = evaluate(item.init, hint, scope, inner)
        const type = hint ?? value.type
        requireNode(!isLiteral(type) && type !== 'function' && type !== 'void', item, 'Expected a typed local value')
        const rhs = expect(value, type)
        const awaited = item.init.type === 'AwaitExpression' && type === value.type
        const local = {
          used: false,
          type,
          code: awaited ? rhs : 'local' + fresh(),
          yes: stableFacts(value.yes),
          no: stableFacts(value.no),
        }
        scope.set(id, local)
        // An awaited result already has a Go binding. Decide whether to discard it after scanning all uses.
        lines.push(() => {
          if (!local.used) return `_ = ${rhs}`
          return awaited ? '' : `${local.code} := ${rhs}`
        })
      } else if (stmt.type === 'ExpressionStatement' && stmt.expression.type === 'AwaitExpression') {
        const value = evaluate(stmt.expression, undefined, scope, inner, true)
        if (value.type !== 'void') lines.push(`_ = ${value.code}`)
      } else if (stmt.type === 'ExpressionStatement' && stmt.expression.type === 'CallExpression') {
        const callee = stmt.expression.callee
        requireNode(
          cleanup && callee.type === 'Identifier' && scope.get(callee.name)?.type === 'function',
          stmt.expression,
          cleanup ? 'Only synchronous helper calls are allowed in finally.' : 'Unawaited call in a shared loader.',
          cleanup ? 'Move async work into try or catch.' : 'Await an async operation or bind a pure result with const.',
        )
        lines.push(`_ = ${evaluate(stmt.expression, undefined, scope, inner).code}`)
      } else if (stmt.type === 'IfStatement') {
        const test = condition(stmt.test, scope, env.models, env.imports)
        const arm = (node, facts) =>
          statements(node.type === 'BlockStatement' ? node.body : [node], branch(scope, facts), inner, cleanup)
        lines.push(`if ${test.code} {`)
        const yes = arm(stmt.consequent, test.yes)
        let no = false
        if (stmt.alternate) {
          lines.push('} else {')
          no = arm(stmt.alternate, test.no)
        }

        lines.push('}')
        exits = yes && no
        if (yes) {
          scope = branch(scope, test.no)
        } else if (no) {
          scope = branch(scope, test.yes)
        }
      } else if (stmt.type === 'TryStatement') {
        exits = attempt(stmt, scope, inner, cleanup)
      } else if (stmt.type === 'ReturnStatement') {
        finish(stmt.argument, scope, inner)
        exits = true
      } else if (stmt.type === 'ThrowStatement') {
        const value = stmt.argument
        const explicit = applicationError(value, scope, env)
        const caught = errorCode(value, scope, env.models, env.imports)
        if (explicit) {
          lines.push(() => fail(inner, `routine.Check(ctx, ${explicit})`))
        } else if (caught) {
          lines.push(() => fail(inner, `routine.Check(ctx, ${caught})`))
        } else {
          requireNode(
            value.type === 'CallExpression' &&
              value.callee.type === 'Identifier' &&
              value.callee.name === 'Error' &&
              !scope.has('Error') &&
              !value.typeParameters &&
              value.arguments.length === 1 &&
              value.arguments[0].type === 'StringLiteral',
            stmt,
            'Only rethrow a caught error or throw Error("message")',
          )
          env.imports.add('errors')
          const message = JSON.stringify(value.arguments[0].value)
          lines.push(() => fail(inner, `routine.Check(ctx, errors.New(${message}))`))
        }
        exits = true
      } else {
        requireNode(false, stmt, 'Use const, await, if, try, throw or return in a shared loader')
      }
    }

    return exits
  }

  try {
    if (fn.body.type === 'BlockStatement') {
      if (!statements(fn.body.body, scope, false)) finish(null, scope, false)
    } else {
      scope.set(contextAccess, node => contextRead(node, scope, env))
      finish(fn.body, scope, false)
    }

    requireNode(result && !isLiteral(result), fn, 'Declare the loader result with Promise<T>')
  } catch (error) {
    throw located(error, current)
  }

  const body = lines
    .map(line => (typeof line === 'function' ? line() : line))
    .filter(Boolean)
    .join('\n')
  if (!needsServices) return { result, body }

  // Each task records its own provider errors, even inside Routine.parallel.
  env.imports.add(goPackages.ssr)
  const returnsValue = !slot && result !== 'void'
  const output = returnsValue ? `(${goType(result)}, error)` : 'error'
  const names = returnsValue ? 'value, err' : 'err'
  const scoped = `out := ssr.LoaderBuffer(ctx)
${names} := func() ${output} {
${body}
}()
if err == nil { err = out.Err() }
return ${names}`
  return { result, body: scoped }
}
