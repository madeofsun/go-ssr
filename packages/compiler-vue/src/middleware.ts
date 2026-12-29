import {
  check,
  condition,
  goType,
  isRoutineResult,
  goPackages,
  compileBody,
  expect,
  expression,
  failure,
  requireNode,
} from '@go-ssr/compiler/core'
import { inputs, queryFields, queryOperations, queryOptions } from './colada.js'
import { destination, routerPackage } from './router.js'

export const compileRouteHook = (fn, code, env, resolve, hook: 'loader' | 'middleware') => {
  const loader = hook === 'loader'
  const location = loader ? '*router.LoaderLocation' : '*router.Location'
  requireNode(
    fn?.type === 'ArrowFunctionExpression' &&
      fn.async &&
      !fn.typeParameters &&
      !fn.returnType &&
      fn.params.length <= (loader ? 1 : 2) &&
      fn.params.every(p => p.type === 'Identifier' && !p.typeAnnotation && !p.optional),
    fn,
    loader
      ? 'Use defineLoader(async to => { ... }) with an inferred parameter.'
      : 'Use defineRouteMiddleware(async (to, from) => { ... }) with inferred parameters and no next callback.',
  )

  const scope = new Map(env.scope)
  if (env.routine) scope.set(env.routine, { type: 'routine' })
  env.models.set(location, {
    name: 'string',
    path: 'string',
    fullPath: 'string',
    params: loader ? 'router.LoaderValues' : 'router.Values',
    query: loader ? 'router.LoaderValues' : 'router.Values',
  })

  fn.params.forEach((param, index) => {
    requireNode(!scope.has(param.name), param, 'Use a distinct route hook parameter name')
    const binding = index === 0 ? { type: location, code: 'to' } : { type: '*router.Location|undefined', code: 'from' }
    scope.set(param.name, binding)
  })

  env.imports.add('context')
  env.imports.add(goPackages.data)
  env.imports.add(routerPackage)
  env.edits?.routeHook(fn)

  let next = 0
  const fresh = () => next++

  const queries = queryOperations(env, fresh, loader)
  const declareLocal = (item, scope, lines, sequential) => {
    if (queries.declare(item, scope, lines, sequential)) return true
    const id = item.id.name
    const factory = item.init.type === 'CallExpression' ? scope.get(item.init.callee.name) : undefined

    if (loader || factory?.type !== 'storeFactory') return false
    requireNode(
      sequential && !item.id.typeAnnotation && !item.init.arguments.length && !item.init.typeParameters,
      item.init,
      'Use const store = useStore() in sequential middleware. Pass data to concurrent tasks.',
    )
    const code = 'store' + fresh()
    const binding = {
      used: false,
      type: 'store',
      captured: { type: 'capturedStore' },
      store: factory.storeFields,
      code,
    }
    scope.set(id, binding)
    env.edits?.bindPinia(item.init)
    lines.push(() => `${binding.used ? code + ' :=' : '_ ='} ${factory.code}(router.AppFrom(ctx).Pinia)`)
    return true
  }

  const decision = (node, bindings, inner, evaluate) => {
    if (!node) return 'nil'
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

  const finish = loader
    ? (node, bindings, inner, evaluate) => {
        const type = node && evaluate(node, undefined, bindings, inner).type
        requireNode(
          !node || type === 'undefined' || type === 'void',
          node,
          'A navigation loader populates the query cache and must return void.',
        )
      }
    : decision

  const { body } = compileBody(fn, scope, { ...env, declareLocal }, resolve, fresh, undefined, {
    result: loader ? 'void' : '*router.Decision',
    finish,
    awaitCall: queries.awaitCall,
  })

  const signature = loader ? 'to *router.LoaderLocation) error' : 'to, from *router.Location) (*router.Decision, error)'
  env.declarations.push(`func ${code}(ctx context.Context, client *data.Client, ${signature} {
${body}
}`)
}

const rerouteGuard = (node, scope, env) => {
  const body = node.consequent.type === 'BlockStatement' ? node.consequent.body : [node.consequent]
  const call = body[0]?.type === 'ExpressionStatement' ? body[0].expression : undefined
  check(
    body.length === 1 &&
      call?.type === 'CallExpression' &&
      call.callee.type === 'Identifier' &&
      call.arguments.length === 1 &&
      scope.get(call.callee.name)?.type === 'reroute',
    'Use if (condition) reroute(destination)',
    node,
  )
  const target = call.arguments[0]
  let redirect: string
  if (target.type === 'BooleanLiteral' && !target.value) {
    redirect = 'Cancelled:true'
  } else if (target.type === 'ObjectExpression') {
    requireNode(env.routes, target, 'Register scanned pages to validate named redirects.')
    const [name, params] = destination(
      target,
      env.routes,
      null,
      (item, type) => expect(expression(item, scope, env.models, env.imports, false, type), type),
      'redirect',
    )
    redirect = `Name:${name},Params:${params}`
  } else {
    redirect = 'Path: ' + expect(expression(target, scope, env.models, env.imports), 'string')
  }
  const test = condition(node.test, scope, env.models, env.imports)
  return `if ${test.code} { return zero,&router.Reroute{${redirect}} }`
}

// Lower the query-options factory to the same cache operation as a shared
// route hook. Vue Router runs the original definition in JavaScript.
const inlineLoaderQuery = (options, parent, env, server) => {
  const { key, query, staleTime } = queryFields(options)
  check(
    query?.type === 'ArrowFunctionExpression' && !query.params.length,
    'Use a query callback without parameters',
    options,
  )
  const keys = key.elements.map(item =>
    expect(expression(item, parent, env.models, env.imports, false, 'string'), 'string'),
  )
  const scope = new Map<string, any>(parent)
  const statements =
    query.body.type === 'BlockStatement'
      ? [...query.body.body]
      : [{ type: 'ReturnStatement' as const, argument: query.body }]
  const last = statements.pop()
  check(last?.type === 'ReturnStatement' && last.argument, 'Return a result from the loader query', query)
  const lines: string[] = []
  let canInterrupt = false
  const evaluate = node => expression(node, scope, env.models, env.imports)
  for (const node of statements) {
    if (node.type === 'IfStatement' && !node.alternate) {
      canInterrupt = true
      lines.push(rerouteGuard(node, scope, env))
      continue
    }
    check(node.type === 'VariableDeclaration', 'Use declarations or a reroute guard', node)
    const item = node.declarations[0]
    check(
      node.kind === 'const' && node.declarations.length === 1 && item.id.type === 'Identifier' && item.init,
      'Use const declarations or a reroute guard in a loader query',
      node,
    )
    const local = 'read' + lines.length
    if (item.init.type === 'AwaitExpression') {
      const call = item.init.argument
      const loader =
        call.type === 'CallExpression' && call.callee.type === 'Identifier' ? scope.get(call.callee.name) : undefined
      check(
        call.type === 'CallExpression' &&
          !call.arguments.length &&
          loader?.type === 'coladaLoader' &&
          (!server || loader.server),
        'Await a named loader available in the same environment',
        item,
      )
      canInterrupt = true
      lines.push(`if err := ${loader.code}(ctx,client,to); err != nil {return zero,err}
      ${local} := router.QueryState[${goType(loader.result)}](ctx,${JSON.stringify(loader.code)}).Data`)
      scope.set(item.id.name, { type: loader.result, code: local })
    } else {
      const value = evaluate(item.init)
      lines.push(`${local} := ${value.code}`)
      scope.set(item.id.name, { type: value.type, code: local })
    }
    lines.push('_ = ' + local)
  }
  const returned = last.argument.type === 'AwaitExpression' ? last.argument.argument : last.argument
  const helper =
    returned.type === 'CallExpression' && returned.callee.type === 'Identifier' && scope.get(returned.callee.name)
  let resultType: string
  let body: string
  if (helper?.type === 'async') {
    check(
      helper.result !== 'void' && !isRoutineResult(helper.result) && !helper.result.includes('undefined'),
      'Return public query data',
      returned,
    )
    const args = inputs(returned, helper, scope, env)
    env.edits?.nestedQuery(query, returned)
    resultType = helper.result
    body = `return ${helper.code}(${['ctx', 'client', ...args].join(', ')})`
  } else {
    const value = evaluate(last.argument)
    resultType = value.type
    body = 'return ' + value.code + ',nil'
  }
  const result = goType(resultType)
  if (server) env.imports.add(goPackages.colada)
  return {
    result: resultType,
    code: `colada.Options[${result}]{
   Key: []string{${keys.join(', ')}},
   StaleTimeMs: ${staleTime},
   Query: func(ctx context.Context, client *data.Client) (${result},error){
    ${canInterrupt ? 'var zero ' + result : ''}
    ${lines.join('\n')}
    ${body}
   },
  }`,
  }
}

export const compileColadaLoader = (call, code, env) => {
  const [factory, options] = call.arguments.slice(call.arguments[0]?.type === 'StringLiteral' ? 1 : 0)
  check(
    factory?.type === 'ArrowFunctionExpression' && !factory.async,
    'Return shared query options from a loader',
    call,
  )
  let server = true
  if (options) {
    check(options.type === 'ObjectExpression', 'Use literal loader options', options)
    for (const field of options.properties) {
      check(
        field.key?.name === 'server' && field.value?.type === 'BooleanLiteral',
        'Only the boolean server option is supported on shared loaders',
        field,
      )
      server = field.value.value
    }
  }
  const body =
    factory.body.type === 'BlockStatement'
      ? [...factory.body.body]
      : [{ type: 'ReturnStatement', argument: factory.body }]
  // The native route already has the normalized, first-value query shape.
  let params = factory.params
  const first = body[0]?.declarations?.[0]
  if (first?.init?.callee && env.scope.get(first.init.callee.name)?.type === 'routeLocation') {
    check(
      first.init.arguments.length === 1 &&
        first.init.arguments[0].name === params[0]?.name &&
        body[0].declarations.length === 1,
      'Normalize the loader destination directly',
      first,
    )
    params = [first.id]
    body.shift()
  }
  const last = body.pop()
  check(last?.type === 'ReturnStatement' && last.argument, 'Return a query options factory call', factory)
  const scope = new Map(env.scope)
  check(params.length <= 1 && params.every(param => param.type === 'Identifier'), 'Use one loader destination', factory)
  if (params.length) scope.set(params[0].name, { type: '*router.LoaderLocation', code: 'to' })
  const lines: string[] = []
  const queries = queryOperations(env, () => lines.length, true)
  for (const node of body) {
    const item = node.declarations?.[0]
    check(
      node.type === 'VariableDeclaration' &&
        node.kind === 'const' &&
        node.declarations.length === 1 &&
        item.id.type === 'Identifier' &&
        item.init,
      'Use const declarations before returning query options',
      node,
    )
    if (queries.declare(item, scope, lines, true)) continue
    const value = expression(item.init, scope, env.models, env.imports)
    const local = 'arg' + lines.length
    lines.push(`${local} := ${value.code}\n_ = ${local}`)
    scope.set(item.id.name, { type: value.type, code: local })
  }
  const query =
    last.argument.type === 'ObjectExpression'
      ? inlineLoaderQuery(last.argument, scope, env, server)
      : queryOptions(last.argument, scope, env)
  env.imports.add(routerPackage)
  if (server) {
    env.imports.add('context')
    env.imports.add(goPackages.data)
    env.declarations.push(`func ${code}(ctx context.Context, client *data.Client, to *router.LoaderLocation) error {
     ${lines.join('\n')}
     return router.LoadQuery(ctx,client,${JSON.stringify(code)},${query.code})
   }`)
  } else env.declarations.push(`var ${code} router.Loader`)
  return { type: 'coladaLoader', code, result: query.result, server }
}
