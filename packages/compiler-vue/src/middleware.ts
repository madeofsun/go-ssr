import { goPackages, compileBody, expect, expression, failure, requireNode } from '@go-ssr/compiler/core'
import { queryOperations } from './colada.js'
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
