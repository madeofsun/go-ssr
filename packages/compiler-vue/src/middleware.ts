import { goPackages, compileBody, expect, expression, failure, requireNode } from '@go-ssr/compiler/core'
import { queryOperations } from './colada.js'
import { destination, routerPackage } from './router.js'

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

  fn.params.forEach((param, index) => {
    requireNode(!scope.has(param.name), param, 'Use a distinct middleware parameter name')
    const binding =
      index === 0 ? { type: '*router.Location', code: 'to' } : { type: '*router.Location|undefined', code: 'from' }
    scope.set(param.name, binding)
  })

  env.imports.add('context')
  env.imports.add(goPackages.data)
  env.imports.add(routerPackage)
  env.edits?.middleware(fn)

  let next = 0
  const fresh = () => next++

  const queries = queryOperations(env, fresh)
  const declareLocal = (item, scope, lines, sequential) => {
    if (queries.declare(item, scope, lines, sequential)) return true
    const id = item.id.name
    const factory = item.init.type === 'CallExpression' ? scope.get(item.init.callee.name) : undefined

    if (factory?.type !== 'storeFactory') return false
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
      initialize: factory.initialize,
      code,
    }
    scope.set(id, binding)
    env.edits?.bindPinia(item.init)
    lines.push(() => `${binding.used ? code + ' :=' : '_ ='} ${factory.code}(router.AppFrom(ctx).Pinia)`)
    return true
  }

  // Publication invalidates getter caches and narrowing based on the old
  // state. End the guard here so no old binding can be read after success.
  const initialize = (call, store, bindings, inner, lines) => {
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
    env.imports.add(goPackages.pinia)
    const args = ['ctx', 'client', 'router.AppFrom(ctx).Pinia', ...inputs]
    lines.push(`if _, err := ${target.code}(${args.join(', ')}); err != nil {
      if err == pinia.ErrRejected { return router.Allow(false), nil }
      return nil, err
    }`)
    return 'nil'
  }

  const decision = (node, bindings, inner, evaluate, lines) => {
    if (!node) return 'nil'
    const call = node.type === 'AwaitExpression' && node.argument
    if (
      call?.type === 'CallExpression' &&
      call.callee.type === 'MemberExpression' &&
      call.callee.object.type === 'Identifier' &&
      call.callee.property.name === 'initialize'
    ) {
      const store = bindings.get(call.callee.object.name)
      if (store?.store) return initialize(call, store, bindings, inner, lines)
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

  const { body } = compileBody(fn, scope, { ...env, declareLocal }, resolve, fresh, undefined, {
    result: '*router.Decision',
    finish: decision,
    awaitCall: queries.awaitCall,
  })

  env.declarations
    .push(`func ${code}(ctx context.Context, client *data.Client, to, from *router.Location) (*router.Decision, error) {
${body}
}`)
}
