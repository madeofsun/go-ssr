import { MagicString } from 'vue/compiler-sfc'
import { asyncModule } from './boundaries.mjs'
import { condition, contextAccess, expression } from './expressions.mjs'
import { branch } from './flow.mjs'
import { expect, field, goType, isLiteral } from './types.mjs'

// Only edit nodes accepted by the same pass that generates the Go function.
// Keep the original TS bodies and source offsets for Vite's TS transform.
export function loaderEdits(source, filename) {
  const js = new MagicString(source)
  let prefix = '__vueGo'
  while (source.includes(prefix)) prefix += '_'
  const ctx = prefix + 'Context', bind = prefix + 'Bind', routine = prefix + 'Routine'
  return {
    loader(decl, fn, name) {
      const args = [ctx, ...fn.params.map(p => p.name)].join(', ')
      const block = fn.body.type === 'BlockStatement'
      js.overwrite(decl.start, fn.body.start, `const ${name} = ${bind}(async (${args}) => ${block ? '' : '('}`)
      const end = block ? ');' : '));'
      if (fn.body.end === decl.end) js.appendLeft(decl.end, end)
      else js.overwrite(fn.body.end, decl.end, end)
    },
    call(node) {
      const fn = node.callee
      js.overwrite(fn.start, fn.end, routine + '.run')
      // Insert inside the call parentheses, including for a zero-argument call.
      const first = node.arguments[0]
      js.appendLeft(first?.extra?.parenStart ?? first?.start ?? node.end - 1,
        `${ctx}, ${fn.name}${first ? ', ' : ''}`)
    },
    context(node) { js.overwrite(node.start, node.end, ctx) },
    result() {
      if (!js.hasChanged()) return
      js.prepend(`import { bindLoader as ${bind}, Routine as ${routine} } from '${asyncModule}'\n`)
      return { code: js.toString(), map: js.generateMap({ source: filename, hires: true, includeContent: true }) }
    },
  }
}

function requireNode(ok, node, message) {
  if (!ok) {
    const error = new Error(message)
    error.loc = node.loc.start
    throw error
  }
}

// A context is a lexical capability, never a serializable value. Only a
// direct .cancelled read (possibly through a const binding) is exposed.
function contextRead(node, scope, env) {
  if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return false
  const { object, property, computed } = node.callee
  if (object.type !== 'Identifier' || scope.get(object.name)?.type !== 'routine') return false
  requireNode(!computed && property.name === 'CTX' && !node.arguments.length && !node.typeParameters,
    node, 'Only Routine.CTX() is supported in sequential loaders')
  env.edits?.context(node)
  return true
}

export function compileLoader(decl, fn, name, code, env, resolve) {
  requireNode(!fn.generator && !fn.typeParameters, fn, 'Use a non-generic async function')
  let scope = new Map(env.scope)
  if (env.routine) scope.set(env.routine, { type: 'routine' })
  const params = []
  const args = ['ctx context.Context', 'client *data.Client']
  for (const param of fn.params) {
    requireNode(param.type === 'Identifier' && !param.optional && param.typeAnnotation,
      param, 'Expected a required typed loader parameter')
    const type = resolve(param.typeAnnotation.typeAnnotation)
    const arg = 'arg' + field(param.name)
    requireNode(!args.some(a => a.startsWith(arg + ' ')), param, 'Duplicate Go parameter ' + arg)
    scope.set(param.name, { type, code: arg })
    params.push(type)
    args.push(`${arg} ${goType(type)}`)
  }
  const annotation = fn.returnType?.typeAnnotation
  let result
  if (annotation) {
    const types = annotation.typeParameters?.params
    requireNode(annotation.typeName?.name === 'Promise' && types?.length === 1,
      annotation, 'Expected an async return type of Promise<T>')
    result = types[0].type === 'TSVoidKeyword' ? 'void' : resolve(types[0])
  }
  env.imports.add('context')
  env.imports.add('vue-go-ssr/go/data')
  env.edits?.loader(decl, fn, name)
  const lines = []
  let current = fn, next = 0
  // Delay error returns until the last return has established any inferred type.
  const fail = () => {
    if (result === 'void') return 'return err'
    const zero = { string: '""', float64: '0', bool: 'false' }[result] ?? 'nil'
    return `return ${zero}, err`
  }
  const checkCancelled = () => `if err := ctx.Err(); err != nil { ${fail()} }`
  lines.push(checkCancelled)

  function evaluate(node, hint, bindings = scope) {
    current = node
    if (node.type !== 'AwaitExpression') {
      return expression(node, bindings, env.models, env.imports, false, hint)
    }
    const call = node.argument
    requireNode(call.callee?.object?.name !== 'Promise', call,
      'Raw Promise helpers are unsupported. Await each operation separately')
    const target = call.callee?.type === 'Identifier' && bindings.get(call.callee.name)
    requireNode(call.type === 'CallExpression' && target?.type === 'async' &&
      !call.typeParameters && !call.callee.extra?.parenthesized, node,
      'Await a previously declared query or async loader call directly')
    requireNode(target.params.length === call.arguments.length, call,
      `Expected ${target.params.length} argument(s) to ${call.callee.name}. Context is supplied automatically`)
    const inputs = call.arguments.map((arg, index) => {
      const type = target.params[index]
      const value = expression(arg, bindings, env.models, env.imports, false, type)
      const input = expect(value, type)
      return target.query ? `*${input}` : input
    })
    env.edits?.call(call)
    const invoke = `${target.code}(${['ctx', 'client', ...inputs].join(', ')})`
    const type = target.result
    const local = 'value' + next++
    if (type === 'void') {
      lines.push(() => `if err := ${invoke}; err != nil { ${fail()} }`)
    } else {
      lines.push(() => `${local}, err := ${invoke}\nif err != nil { ${fail()} }`)
    }
    lines.push(checkCancelled)
    return { type, code: local }
  }

  function finish(node, bindings = scope) {
    const value = node ? evaluate(node, result, bindings) : { type: 'void' }
    result ??= value.type === 'int' ? 'float64' : value.type
    requireNode(!isLiteral(result) && result !== 'function', current, 'Expected a typed async data result')
    if (result === 'void' || value.type === 'void') {
      requireNode(value.type === result, current, 'Expected a matching Promise<void> result')
      lines.push('return ctx.Err()')
    } else {
      lines.push(`return ${expect(value, result)}, nil`)
    }
  }

  try {
    // Limit context reads to the active async scope, including in conditions.
    scope.set(contextAccess, node => contextRead(node, scope, env))
    const statements = fn.body.type === 'BlockStatement' ? fn.body.body : []
    if (fn.body.type !== 'BlockStatement') finish(fn.body)
    for (const stmt of statements) {
      current = stmt
      if (stmt.type === 'VariableDeclaration') {
        const [item] = stmt.declarations
        requireNode(stmt.kind === 'const' && stmt.declarations.length === 1 &&
          item.id.type === 'Identifier' && item.init, stmt, 'Use one initialized const per loader statement')
        const id = item.id.name
        requireNode(!scope.has(id), item, 'Use a distinct local name in a loader')
        const hint = item.id.typeAnnotation && resolve(item.id.typeAnnotation.typeAnnotation)
        if (contextRead(item.init, scope, env)) {
          requireNode(!hint, item, 'Let TypeScript infer the routine context')
          scope.set(id, { type: 'context' })
          continue
        }
        const value = evaluate(item.init, hint)
        const type = hint ?? value.type
        requireNode(!isLiteral(type) && type !== 'function' && type !== 'void', item, 'Expected a typed local value')
        const rhs = expect(value, type)
        const awaited = item.init.type === 'AwaitExpression' && type === value.type
        const local = { type, code: awaited ? rhs : 'local' + next++, yes: value.yes, no: value.no }
        scope.set(id, local)
        lines.push(() => local.used ? (awaited ? '' : `${local.code} := ${rhs}`) : `_ = ${rhs}`)
      } else if (stmt.type === 'ExpressionStatement' && stmt.expression.type === 'AwaitExpression') {
        const value = evaluate(stmt.expression)
        if (value.type !== 'void') lines.push(`_ = ${value.code}`)
      } else if (stmt.type === 'ExpressionStatement' && stmt.expression.type === 'CallExpression') {
        requireNode(false, stmt, 'Unawaited call. Use await for an async operation or bind a pure result with const')
      } else if (stmt.type === 'IfStatement' && !stmt.alternate) {
        const yes = stmt.consequent
        const ret = yes.type === 'BlockStatement' && yes.body.length === 1 ? yes.body[0] : yes
        requireNode(ret.type === 'ReturnStatement', stmt, 'Expected a single early return in a loader guard')
        const test = condition(stmt.test, scope, env.models, env.imports)
        lines.push(`if ${test.code} {`)
        finish(ret.argument, branch(scope, test.yes))
        lines.push('}')
        scope = branch(scope, test.no)
      } else if (stmt.type === 'ReturnStatement') {
        requireNode(stmt === statements.at(-1), stmt, 'Expected the final loader return')
        finish(stmt.argument)
      } else {
        requireNode(false, stmt, 'Use const, await, an early return or a final return in a sequential loader')
      }
    }
    if (fn.body.type === 'BlockStatement' && statements.at(-1)?.type !== 'ReturnStatement') finish()
  } catch (error) {
    error.loc ??= current.loc.start
    throw error
  }
  const output = result === 'void' ? 'error' : `(${goType(result)}, error)`
  const body = lines.map(line => typeof line === 'function' ? line() : line).filter(Boolean).join('\n')
  env.declarations.push(`func ${code}(${args.join(', ')}) ${output} {\n${body}\n}`)
  return { type: 'async', code, params, result }
}
