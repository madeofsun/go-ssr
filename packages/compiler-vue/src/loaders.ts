import { MagicString } from 'vue/compiler-sfc'
import { asyncModule } from './boundaries.js'
import { condition, contextAccess, expression } from './expressions.js'
import { destination } from './router.js'
import { branch } from './flow.js'
import { failure, located } from './diagnostics.js'
import { allows, baseType, expect, field, goType, isLiteral, union } from './types.js'

export type TransformResult = { code: string; map: ReturnType<MagicString['generateMap']> }

type Binding = {
  type: string
  code?: string
  store?: object
  storeFields?: object
  initialize?: object
}

// Only edit nodes accepted by the same pass that generates the Go function.
// Keep the original TS bodies and source offsets for Vite's TS transform.
export const loaderEdits = (source, filename) => {
  const js = new MagicString(source)
  let prefix = '__vueGo'
  while (source.includes(prefix)) prefix += '_'
  const ctx = prefix + 'Context',
    bind = prefix + 'Bind',
    routine = prefix + 'Routine'

  return {
    loader(decl, fn, name) {
      const args = [ctx, ...fn.params.map(p => p.name)].join(', ')
      const block = fn.body.type === 'BlockStatement'
      js.overwrite(decl.start, fn.body.start, `const ${name} = ${bind}(async (${args}) => ${block ? '' : '('}`)
      const end = block ? ');' : '));'
      if (fn.body.end === decl.end) js.appendLeft(decl.end, end)
      else js.overwrite(fn.body.end, decl.end, end)
    },
    middleware(fn) {
      const args = [ctx, ...fn.params.map(p => p.name)].join(', ')
      js.overwrite(fn.start, fn.body.extra?.parenStart ?? fn.body.start, `async (${args}) => `)
    },
    store(call) {
      js.appendLeft(call.end - 1, ctx + '.app.pinia')
    },
    initialize(fn) {
      const args = [...fn.params.map(p => p.name), `${ctx} = ${routine}.createContext()`]
      js.overwrite(fn.start, fn.body.start, `async function initialize(${args.join(', ')}) `)
    },
    initializeCall(call) {
      const comma = call.extra?.trailingComma
      js.appendLeft(comma ?? call.end - 1, (call.arguments.length ? ', ' : '') + ctx)
    },
    call(node) {
      const fn = node.callee
      js.overwrite(fn.start, fn.end, routine + '.run')
      // Insert inside the call parentheses, including for a zero-argument call.
      const first = node.arguments[0]
      js.appendLeft(first?.extra?.parenStart ?? first?.start ?? node.end - 1, `${ctx}, ${fn.name}${first ? ', ' : ''}`)
    },
    operation(call) {
      const [first] = call.arguments
      js.overwrite(call.callee.start, call.callee.end, routine + '.' + call.callee.property.name)
      js.appendLeft(first.extra?.parenStart ?? first.start, ctx + ', ')
    },
    task(fn) {
      js.overwrite(fn.start, fn.body.extra?.parenStart ?? fn.body.start, `async (${ctx}) => `)
    },
    context(node) {
      js.overwrite(node.start, node.end, ctx)
    },
    result(): TransformResult | undefined {
      if (!js.hasChanged()) return
      js.prepend(`import { bindLoader as ${bind}, Routine as ${routine} } from '${asyncModule}'\n`)
      return { code: js.toString(), map: js.generateMap({ source: filename, hires: true, includeContent: true }) }
    },
  }
}

const requireNode: (ok: unknown, node, message: string, hint?: string) => asserts ok = (ok, node, message, hint) => {
  if (!ok) throw failure(node, message, hint)
}

// A context is a lexical capability, never a serializable value. Only a
// direct .cancelled read (possibly through a const binding) is exposed.
const contextRead = (node, scope, env) => {
  if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return false
  const { object, property, computed } = node.callee
  if (object.type !== 'Identifier' || scope.get(object.name)?.type !== 'routine' || property.name !== 'CTX')
    return false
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
  )
    return fn.property.name
}

const milliseconds = (node, bindings, env) => {
  let literal
  if (node.type === 'NumericLiteral') literal = node.value
  if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral') {
    literal = -node.argument.value
  }
  requireNode(
    literal === undefined || (Number.isInteger(literal) && literal >= 0 && literal <= 2147483647),
    node,
    'Expected integer milliseconds from 0 to 2147483647',
  )
  const value = expression(node, bindings, env.models, env.imports, false, 'float64')
  requireNode(
    value.type === 'int' || value.type === 'float64',
    node,
    'Expected a number of milliseconds',
    'Pass a whole number from 0 to 2147483647.',
  )
  return expect(value, 'float64')
}

export const compileLoader = (decl, fn, name, code, env, resolve) => {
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
  env.imports.add('vue-go-ssr/go/data')
  env.edits?.loader(decl, fn, name)
  let next = 0
  const { result, body } = compileBody(fn, scope, env, resolve, () => next++)
  const output = result === 'void' ? 'error' : `(${goType(result)}, error)`
  env.declarations.push(`func ${code}(${args.join(', ')}) ${output} {\n${body}\n}`)
  return { type: 'async', code, params, result }
}

export const compileMiddleware = (fn, code, env, resolve) => {
  requireNode(
    fn?.type === 'ArrowFunctionExpression' &&
      fn.async &&
      !fn.typeParameters &&
      !fn.returnType &&
      fn.params.length <= 2 &&
      fn.params.every(p => p.type === 'Identifier' && !p.typeAnnotation && !p.optional),
    fn,
    'Use defineRouteMiddleware(async (to, from) => { ... }) with inferred parameters and no next callback.',
  )
  const scope = new Map(env.scope)
  if (env.routine) scope.set(env.routine, { type: 'routine' })
  env.models.set('*router.Location', {
    name: 'string',
    path: 'string',
    fullPath: 'string',
    params: 'router.Values',
    query: 'router.Values',
  })
  fn.params.forEach((p, index) => {
    requireNode(!scope.has(p.name), p, 'Use a distinct middleware parameter name')
    scope.set(
      p.name,
      index ? { type: '*router.Location|undefined', code: 'from' } : { type: '*router.Location', code: 'to' },
    )
  })
  env.imports.add('context')
  env.imports.add('vue-go-ssr/go/data')
  env.imports.add('vue-go-ssr/go/router')
  env.edits?.middleware(fn)
  let next = 0
  const { body } = compileBody(fn, scope, env, resolve, () => next++, undefined, true)
  env.declarations
    .push(`func ${code}(ctx context.Context, client *data.Client, to, from *router.Location) (*router.Decision, error) {
${body}
}`)
}

// Task bodies use the same control flow as loaders. Share the name supply
// so nested tasks can capture outer locals without accidentally shadowing them.
const compileBody = (fn, scope, env, resolve, fresh, slot?, middleware = false) => {
  const lines: (string | (() => string))[] = []
  const declared = middleware ? '*router.Decision' : (resultType(fn, resolve) ?? slot?.type)
  let result = declared,
    current = fn,
    hasTry = false

  // A protected block can fall through, return from the loader or propagate
  // an error. The extra boolean distinguishes fallthrough from returning a
  // zero value (including null). Emit the tuples after inferring the result.
  const completion = (inner, value, err, returned) => {
    if (!inner && slot) {
      if (!returned) return 'return ' + err
      const rhs = slot.type ? expect({ type: result, code: value }, slot.type) : value
      return `${slot.code} = ${rhs}\nreturn nil`
    }

    const zero = { string: '""', float64: '0', bool: 'false' }[result] ?? 'nil'
    const fields = result === 'void' ? [] : [value ?? zero]
    if (inner) fields.push(String(returned))
    fields.push(err)
    return 'return ' + fields.join(', ')
  }

  const fail = (inner, error = 'err') => completion(inner, null, error, false)
  const checkCancelled = inner => `if err := ctx.Err(); err != nil { ${fail(inner)} }`
  lines.push(() => checkCancelled(false))

  const callback = (task, bindings, method, slot) => {
    requireNode(
      task.type === 'ArrowFunctionExpression' && task.async && !task.params.length && !task.typeParameters,
      task,
      `Routine.${method} requires an async arrow callback with no parameters.`,
      'Use async () => await load(...). The compiler injects the child context.',
    )
    env.edits?.task(task)
    const child = new Map<string, Binding>(bindings)
    for (const [id, binding] of child) {
      if (binding.store) child.set(id, { type: 'capturedStore' })
      if (binding.type === 'context') child.set(id, { type: 'outerContext' })
    }

    const { result, body } = compileBody(task, child, env, resolve, fresh, slot)
    return { result, code: `func(ctx context.Context) error {\n${body}\n}` }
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
    env.imports.add('vue-go-ssr/go/routine')
    env.edits?.operation(call)

    if (!timeout) {
      lines.push(() => `if err := routine.Sleep(ctx, ${ms}); err != nil { ${fail(inner)} }`)
      return { type: 'void' }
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
    env.imports.add('vue-go-ssr/go/routine')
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

  const evaluate = (node, hint, bindings, inner, discard = false) => {
    current = node
    if (node.type !== 'AwaitExpression') {
      return expression(node, bindings, env.models, env.imports, false, hint)
    }

    const call = node.argument
    const method = routineMethod(call, bindings)
    if (method === 'parallel') return parallel(call, hint, bindings, inner, discard)
    if (method === 'sleep' || method === 'withTimeout') return timer(call, method, hint, bindings, inner, discard)
    const target = call.callee?.type === 'Identifier' && bindings.get(call.callee.name)
    requireNode(
      call.type === 'CallExpression' &&
        target?.type === 'async' &&
        !call.typeParameters &&
        !call.callee.extra?.parenthesized,
      node,
      'Await a previously declared query or async loader call directly',
      'Declare the loader above its caller in the same *.go.ts file and use await load(...).',
    )
    requireNode(
      target.params.length === call.arguments.length,
      call,
      `Expected ${target.params.length} argument(s) to ${call.callee.name}. Context is supplied automatically`,
    )
    const inputs = call.arguments.map((arg, index) => {
      const type = target.params[index]
      const value = expression(arg, bindings, env.models, env.imports, false, type)
      const input = expect(value, type)
      return target.query ? `*${input}` : input
    })
    env.edits?.call(call)
    if (hasTry && target.query) lines.push(() => checkCancelled(inner))
    const invoke = `${target.code}(${['ctx', 'client', ...inputs].join(', ')})`
    const type = target.result
    const local = 'value' + fresh()
    if (type === 'void') {
      lines.push(() => `if err := ${invoke}; err != nil { ${fail(inner)} }`)
    } else {
      lines.push(() => `${local}, err := ${invoke}\nif err != nil { ${fail(inner)} }`)
    }

    lines.push(() => checkCancelled(inner))
    return { type, code: local }
  }

  // Publication invalidates getter caches and narrowing based on the old
  // state. End the guard here so no old binding can be read after success.
  const initialize = (call, store, bindings, inner) => {
    const target = store.initialize
    requireNode(
      target && !inner && !call.callee.computed && !call.typeParameters,
      call,
      'Return await store.initialize(...) directly from middleware outside try/catch.',
    )
    requireNode(
      target.params.length === call.arguments.length,
      call,
      `Expected ${target.params.length} argument(s) to initialize`,
    )
    const inputs = call.arguments.map((arg, index) => {
      const type = target.params[index]
      return expect(expression(arg, bindings, env.models, env.imports, false, type), type)
    })
    env.edits?.initializeCall(call)
    env.imports.add('vue-go-ssr/go/pinia')
    const args = ['ctx', 'client', 'router.AppFrom(ctx).Pinia', ...inputs]
    lines.push(`if _, err := ${target.code}(${args.join(', ')}); err != nil {
      if err == pinia.ErrRejected { return router.Allow(false), nil }
      return nil, err
    }`)
    return 'nil'
  }

  const decision = (node, bindings, inner) => {
    if (!node) return 'nil'
    const call = node.type === 'AwaitExpression' && node.argument
    if (
      call?.type === 'CallExpression' &&
      call.callee.type === 'MemberExpression' &&
      call.callee.object.type === 'Identifier' &&
      call.callee.property.name === 'initialize'
    ) {
      const store = bindings.get(call.callee.object.name)
      if (store?.store) return initialize(call, store, bindings, inner)
    }

    if (node.type === 'ObjectExpression') {
      requireNode(env.routes, node, 'Register scanned pages with vueGoBoundaries to validate named redirects.')
      const [name, params] = destination(
        node,
        env.routes,
        null,
        (item, type) => expect(expression(item, bindings, env.models, env.imports, false, type), type),
        'redirect',
      )
      return `&router.Decision{Name: ${name}, Params: ${params}}`
    }

    const value = evaluate(node, undefined, bindings, inner)
    if (value.type === 'undefined' || value.type === 'void') return 'nil'
    if (value.type === 'bool') return `router.Allow(${value.code})`
    if (value.type === 'string') return `&router.Decision{Path: ${value.code}}`
    throw failure(node, 'Return a boolean, an internal path, a named route or nothing from middleware.')
  }

  const finish = (node, bindings, inner) => {
    if (middleware) {
      const code = decision(node, bindings, inner)
      lines.push(() => success(inner, code))
      return
    }

    const value = node ? evaluate(node, declared, bindings, inner) : { type: 'void' }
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
    if (!inner && result === 'void') return 'return ctx.Err()'
    const guard = !inner && hasTry ? checkCancelled(false) + '\n' : ''
    return guard + completion(inner, code, 'nil', true)
  }

  const attempt = (stmt, bindings, inner, cleanup) => {
    hasTry = true
    const index = fresh()
    const value = 'result' + index,
      done = 'returned' + index,
      error = 'failure' + index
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
      lines.push(`if ${error} != nil {`)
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

      if (stmt.type === 'VariableDeclaration') {
        const [item] = stmt.declarations
        requireNode(
          stmt.kind === 'const' && stmt.declarations.length === 1 && item.init,
          stmt,
          'Use one initialized const per loader statement',
        )

        if (item.id.type === 'ObjectPattern') {
          requireNode(
            item.init.type === 'AwaitExpression' &&
              routineMethod(item.init.argument, scope) === 'parallel' &&
              !item.id.typeAnnotation,
            item.id,
            'Destructure only an awaited Routine.parallel group with inferred types',
          )
          const value = evaluate(item.init, undefined, scope, inner)
          const fields = env.models.get(value.type)
          for (const prop of item.id.properties) {
            requireNode(
              prop.type === 'ObjectProperty' && !prop.computed && prop.value.type === 'Identifier',
              prop,
              'Use named parallel results without rest or defaults',
            )
            const key = prop.key.name ?? prop.key.value
            requireNode(Object.hasOwn(fields, key), prop, 'Unknown parallel result ' + key)
            requireNode(!scope.has(prop.value.name), prop, 'Use a distinct local name in a loader')
            scope.set(prop.value.name, { type: fields[key], code: value.code + '.' + field(key) })
          }
          continue
        }

        requireNode(item.id.type === 'Identifier', item.id, 'Use a named const in a loader')
        const id = item.id.name
        requireNode(!scope.has(id), item, 'Use a distinct local name in a loader')
        const factory = item.init.type === 'CallExpression' ? scope.get(item.init.callee.name) : undefined

        if (factory?.type === 'storeFactory') {
          requireNode(
            middleware && !item.id.typeAnnotation && !item.init.arguments.length && !item.init.typeParameters,
            item.init,
            'Use const store = useStore() in sequential middleware. Pass data to concurrent tasks.',
          )
          const code = 'store' + fresh()
          const binding = {
            used: false,
            type: 'store',
            store: factory.storeFields,
            initialize: factory.initialize,
            code,
          }
          scope.set(id, binding)
          env.edits?.store(item.init)
          lines.push(() => `${binding.used ? code + ' :=' : '_ ='} ${factory.code}(router.AppFrom(ctx).Pinia)`)
          continue
        }

        const hint = item.id.typeAnnotation && resolve(item.id.typeAnnotation.typeAnnotation)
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
        const local = { used: false, type, code: awaited ? rhs : 'local' + fresh(), yes: value.yes, no: value.no }
        scope.set(id, local)
        lines.push(() => (local.used ? (awaited ? '' : `${local.code} := ${rhs}`) : `_ = ${rhs}`))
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
        if (yes) scope = branch(scope, test.no)
        else if (no) scope = branch(scope, test.yes)
      } else if (stmt.type === 'TryStatement') {
        exits = attempt(stmt, scope, inner, cleanup)
      } else if (stmt.type === 'ReturnStatement') {
        finish(stmt.argument, scope, inner)
        exits = true
      } else if (stmt.type === 'ThrowStatement') {
        const caught = stmt.argument.type === 'Identifier' ? scope.get(stmt.argument.name) : undefined
        requireNode(caught?.type === 'caught', stmt, 'Only rethrow a caught error with throw error')
        lines.push(() => fail(inner, caught.code))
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
  return { result, body }
}
