import {
  type AsyncBinding,
  bindPattern,
  type script,
  check,
  constant,
  expect,
  expression,
  field,
  goPackages,
  goType,
  isRoutineResult,
  typeOf,
  union,
} from '@go-ssr/compiler/core'

export const suspenseQueryModule = '@go-ssr/platform-vue/colada'

type Expression = Extract<ReturnType<typeof script>[number], { type: 'ExpressionStatement' }>['expression']

type QueryFactory = {
  type: 'queryFactory'
  code: string
  params: string[]
  result: string
}

type Options = {
  code: string
  result: string
}

export const inputs = (call, target: AsyncBinding | QueryFactory, scope, env) => {
  check(
    !call.typeParameters && call.arguments.length === target.params.length,
    `Expected ${target.params.length} argument(s) to ${call.callee.name}`,
    call,
  )
  return target.params.map((type, i) => {
    const value = expect(expression(call.arguments[i], scope, env.models, env.imports, false, type), type)
    return 'query' in target && target.query ? '*' + value : value
  })
}

type QueryFields = {
  key: Extract<Expression, { type: 'ArrayExpression' }>
  query: Expression | undefined
  staleTime: number
}

export const queryFields = (body: Expression): QueryFields => {
  check(body.type === 'ObjectExpression', 'Return a literal { key, query, staleTime } from defineQueryOptions', body)
  const options = new Map<string, Expression>()
  for (const property of body.properties) {
    const name = property.type === 'ObjectProperty' && property.key.type === 'Identifier' ? property.key.name : ''
    check(
      property.type === 'ObjectProperty' &&
        !property.computed &&
        ['key', 'query', 'staleTime'].includes(name) &&
        !options.has(name),
      'Shared queries support only key, query and staleTime once each',
      property,
    )
    options.set(name, property.value as Expression)
  }
  const key = options.get('key')
  check(
    key?.type === 'ArrayExpression' &&
      key.elements.length &&
      key.elements.every(item => item && item.type !== 'SpreadElement'),
    'Use a nonempty array of strings for a shared query key',
    key ?? body,
  )
  const stale = options.get('staleTime')
  check(
    !stale || (stale.type === 'NumericLiteral' && Number.isSafeInteger(stale.value) && stale.value >= 0),
    'Use a nonnegative integer staleTime in milliseconds',
    stale,
  )
  return { key, query: options.get('query'), staleTime: stale?.value ?? 5000 }
}

const readOptions = (body: Expression) => {
  const { key, query, staleTime } = queryFields(body)
  check(
    query?.type === 'ArrowFunctionExpression' &&
      !query.params.length &&
      !query.typeParameters &&
      !query.returnType &&
      !query.async &&
      query.body.type === 'CallExpression' &&
      query.body.callee.type === 'Identifier' &&
      !query.body.extra?.parenthesized,
    'Use query: () => loader(...) with a previously declared shared loader',
    query ?? body,
  )
  // Pinia Colada 2 defaults to five seconds.
  return { key, query, call: query.body, name: query.body.callee.name, staleTime }
}

const compileFactory = (item, env): QueryFactory => {
  const { id, init } = item
  const [fn] = init.arguments
  check(
    id.type === 'Identifier' &&
      !id.typeAnnotation &&
      !init.typeParameters &&
      init.arguments.length === 1 &&
      fn.type === 'ArrowFunctionExpression' &&
      !fn.async &&
      !fn.typeParameters &&
      !fn.returnType &&
      fn.params.length <= 1,
    'Use defineQueryOptions((params: Params) => ({ key, query, staleTime }))',
    item,
  )
  const scope = new Map(env.scope)
  const params: string[] = []
  const args: string[] = []
  for (const param of fn.params) {
    check(
      param.type === 'Identifier' && !param.optional && param.typeAnnotation,
      'Use one named, typed query parameter',
      param,
    )
    const type = typeOf(param.typeAnnotation.typeAnnotation, env.types)
    scope.set(param.name, { type, code: 'params' })
    params.push(type)
    args.push('params ' + goType(type))
  }
  const { key, query, call, name, staleTime } = readOptions(fn.body)
  const parts = key.elements.map(node =>
    expect(expression(node, scope, env.models, env.imports, false, 'string'), 'string'),
  )
  const loader = scope.get(name) as AsyncBinding | undefined
  check(
    loader?.type === 'async' &&
      loader.result !== 'void' &&
      !isRoutineResult(loader.result) &&
      !loader.result.includes('undefined') &&
      !loader.result.includes('_spread'),
    'A shared query must call a typed loader returning public data',
    call,
  )
  const values = inputs(call, loader, scope, env)
  env.edits?.queryLoader(query, call, fn.body)
  const code = env.symbols.declare(env.filename, field(id.name), id, true)
  check(!env.functions.has(code) && !env.models.has('*' + code), 'Duplicate query factory ' + id.name, id)
  env.functions.add(code)
  for (const pkg of ['context', goPackages.data, goPackages.colada]) env.imports.add(pkg)
  const result = goType(loader.result)
  const run = `${loader.code}(${['ctx', 'client', ...values].join(', ')})`
  const body = result.startsWith('[]')
    ? `value, err := ${run}
 if value == nil { value = ${result}{} }
 return value, err`
    : 'return ' + run
  env.declarations.push(`func ${code}(${args.join(', ')}) colada.Options[${result}] {
  return colada.Options[${result}]{
   Key: []string{${parts.join(', ')}},
   StaleTimeMs: ${staleTime},
   Query: func(ctx context.Context, client *data.Client) (${result},error){
    ${body}
   },
  }
 }`)
  return { type: 'queryFactory', code, params, result: loader.result }
}

export const queryModule = (node, env, exports, hook) => {
  if (node.type === 'ImportDeclaration' && node.source.value === '@pinia/colada') {
    const [spec] = node.specifiers
    const api = hook ? 'useQueryCache' : 'defineQueryOptions'
    check(
      !env.store &&
        node.importKind !== 'type' &&
        node.specifiers.length === 1 &&
        spec.type === 'ImportSpecifier' &&
        spec.importKind !== 'type' &&
        spec.imported.name === api,
      `Import ${api} directly from @pinia/colada in a shared ${hook ?? 'query module'}`,
      node,
    )
    env.scope.set(spec.local.name, { type: api })
    return true
  }
  const decl = node.declaration ?? node
  const item = decl.declarations?.[0]
  if (
    item?.init?.type !== 'CallExpression' ||
    item.init.callee.type !== 'Identifier' ||
    env.scope.get(item.init.callee.name)?.type !== 'defineQueryOptions'
  ) {
    return false
  }

  check(
    node.type === 'ExportNamedDeclaration' && decl.kind === 'const' && decl.declarations.length === 1,
    'Export a single const query factory',
    decl,
  )
  const value = compileFactory(item, env)
  exports.set(item.id.name, value)
  env.scope.set(item.id.name, value)
  return true
}

export const queryOptions = (node, scope, env): Options => {
  if (node.type === 'Identifier') {
    const value = scope.get(node.name)
    check(value?.type === 'queryOptions', 'Expected shared query options', node)
    return value
  }
  const target = node.type === 'CallExpression' && node.callee.type === 'Identifier' && scope.get(node.callee.name)
  check(target?.type === 'queryFactory', 'Call an imported defineQueryOptions factory', node)
  const args = inputs(node, target, scope, env)
  return { code: `${target.code}(${args.join(', ')})`, result: target.result }
}

const cacheCall = (call, scope) => {
  if (call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return
  const { object, property, computed } = call.callee
  const cache = object.type === 'Identifier' && scope.get(object.name)
  if (cache?.type !== 'queryCache') return
  check(
    !computed && !call.typeParameters && call.arguments.length === 1,
    'Pass exactly one argument to a query cache operation',
    call,
  )
  return { cache, method: property.name }
}

export const queryOperations = (env, fresh, loader = false) => {
  const ensure = (call, scope) => {
    const op = cacheCall(call, scope)
    check(op?.method === 'ensure', 'Use cache.ensure(options) to obtain the query entry', call)
    const options = queryOptions(call.arguments[0], scope, env)
    env.imports.add(goPackages.colada)
    return { code: `colada.Ensure(${op.cache.code}, ${options.code})`, result: options.result }
  }
  return {
    declare(item, scope, lines, sequential) {
      const { init, id } = item
      if (init.type !== 'CallExpression') return false
      const factory = init.callee.type === 'Identifier' && scope.get(init.callee.name)
      const op = cacheCall(init, scope)
      if (!op && factory?.type !== 'useQueryCache' && factory?.type !== 'queryFactory') return false
      check(
        (loader || sequential) && !id.typeAnnotation,
        'Declare query cache bindings with inferred types in a navigation loader or sequential middleware',
        item,
      )
      if (factory?.type === 'useQueryCache') {
        check(!init.typeParameters && !init.arguments.length, 'Use useQueryCache() with the current app', init)
        env.edits?.bindPinia(init)
        scope.set(id.name, { type: 'queryCache', code: 'router.AppFrom(ctx).Queries' })
        return true
      }
      const value = op ? ensure(init, scope) : queryOptions(init, scope, env)
      const code = 'query' + fresh()
      lines.push(`${code} := ${value.code}\n_ = ${code}`)
      scope.set(id.name, { code, type: op ? 'queryEntry' : 'queryOptions', result: value.result })
      return true
    },
    awaitCall(call, scope) {
      const op = cacheCall(call, scope)
      if (!op) return
      check(
        op.method === 'refresh' || (!loader && op.method === 'fetch'),
        loader
          ? 'Await cache.refresh(entry) in a navigation loader'
          : 'Await cache.refresh(entry) or cache.fetch(entry)',
        call,
      )
      const [arg] = call.arguments
      const entry = arg.type === 'Identifier' ? scope.get(arg.name) : ensure(arg, scope)
      check(arg.type !== 'Identifier' || entry?.type === 'queryEntry', 'Pass an entry from cache.ensure(options)', arg)
      env.edits?.cacheOperation(call)
      const type = `*colada.State[${goType(entry.result)}]`
      env.models.set(type, { data: entry.result, status: 'string' })
      return { type, code: `${entry.code}.${field(op.method)}(ctx, client)` }
    },
  }
}

// Vue tracks reads inside the getter. Go evaluates the same factory once
// with the props and bindings of the current render.
const setupOptions = (node: Expression, env) => {
  if (node.type !== 'ArrowFunctionExpression') return queryOptions(node, env.scope, env)

  check(
    !node.async && !node.typeParameters && !node.params.length && node.body.type === 'CallExpression',
    'Use a synchronous options getter like () => optionsFactory(props.id)',
    node,
  )
  return queryOptions(node.body, env.scope, env)
}

export const setupLoader = (id, call, env, loader) => {
  check(id?.type === 'ObjectPattern' && call.arguments.length === 0, 'Destructure the loader result in setup', call)
  env.imports.add(goPackages.colada)
  env.models.set('*colada.QueryError', { message: 'string' })
  const code = 'loader' + env.locals.length
  const data = loader.server ? loader.result : union([loader.result, 'undefined'])
  const read = loader.server || loader.result.startsWith('*') ? code + '.Data' : code + '.OptionalData()'
  env.locals.push({
    statement: `${code} := ssr.LoaderResult[${goType(loader.result)}](out,${JSON.stringify(loader.code)})\n_ = ${code}`,
  })
  const members = new Map([
    ['data', { ref: constant(data, read) }],
    ['error', { ref: constant('*colada.QueryError|null', code + '.Error') }],
    ['isLoading', { ref: constant('bool', 'false') }],
  ])
  bindPattern(id, { members }, env, env.scope, (target, value) => {
    env.scope.set(target.name, value)
    env.members.set(target.name, value.ref ?? value)
  })
}

export const setupQuery = (id, call, env, suspense = false) => {
  const api = suspense ? 'await useSuspenseQuery' : 'useQuery'
  check(
    !call.typeParameters &&
      call.arguments.length === 1 &&
      id?.type === 'ObjectPattern' &&
      !id.typeAnnotation &&
      id.properties.length,
    `Use const { data } = ${api}(optionsFactory(...)) in shared setup`,
    call,
  )
  const options = setupOptions(call.arguments[0], env)
  const result = options.result
  const data = result.endsWith('|null') ? result : union([result, 'undefined'])
  const fields = new Map([
    [
      'data',
      { type: data, value: (state: string) => (result.startsWith('*') ? `${state}.Data` : `${state}.OptionalData()`) },
    ],
    ['status', { type: 'string', value: (state: string) => `${state}.Status` }],
    ['error', { type: '*colada.QueryError|null', value: (state: string) => `${state}.Error` }],
    ['isPending', { type: 'bool', value: (state: string) => state + '.Status == "pending"' }],
    ['isLoading', { type: 'bool', value: () => 'false' }],
    ['asyncStatus', { type: 'string', value: () => '"idle"' }],
  ])
  let state: string | undefined
  const members = new Map()
  const prefix = 'query' + env.locals.length
  for (const [name, field] of fields) {
    const code = prefix + name
    if (!state) {
      state = prefix
      if (!suspense) env.prefetch ??= []
      const read = suspense ? 'ssr.UseQuery(out, ' : 'ssr.PrefetchQuery(out, &pendingQueries, '
      env.locals.push({
        statement: `${state} := ${read}${options.code})
if out.Err() != nil { return }
_ = ${state}`,
      })
    }

    if (name === 'error') {
      env.imports.add(goPackages.colada)
      env.models.set('*colada.QueryError', { message: 'string' })
    }
    env.locals.push({
      statement: `${code} := ${field.value(state)}
_ = ${code}`,
    })
    if (!suspense) env.prefetch.push(`${code} = ${field.value(state)}`)
    const binding = constant(field.type, code)
    members.set(name, { ref: binding })
  }
  bindPattern(id, { members }, env, env.scope, (target, value) => {
    env.scope.set(target.name, value)
    env.members.set(target.name, value.ref ?? value)
  })
}
