import {
  allows,
  branch,
  condition,
  expect,
  expression,
  failure,
  field,
  goPackages,
  goType,
  isLiteral,
  isRecordDeclaration,
  recordCode,
  resultBody,
} from '@go-ssr/compiler/core'
import { checkBinding, clientMacro } from './client-only.js'
import { storeMember } from './bindings.js'

const named = (node, name) => node.type === 'ImportSpecifier' && node.imported.name === name

export const checkPiniaImport = (filename, node, shared) => {
  if (node.type !== 'ImportDeclaration' || node.specifiers.some(s => s.type !== 'ImportSpecifier')) {
    throw failure(node, 'Use direct named imports from pinia so store definitions can be checked.')
  }

  for (const spec of node.specifiers) {
    const name = spec.imported.name ?? spec.imported.value
    if (name === 'defineStore' && !filename.startsWith('src/stores/')) {
      throw failure(spec, 'Define Pinia stores in src/stores/*.go.ts.')
    }
    if (shared && name !== (filename.endsWith('.go.vue') ? 'storeToRefs' : 'defineStore')) {
      throw failure(spec, 'Only defineStore in stores and storeToRefs in component setup are supported during SSR.')
    }
  }
}

export const registerStore = (ids, filename, id) => {
  const previous = ids.get(id.value)
  if (previous && previous !== filename) {
    throw failure(id, `Duplicate Pinia store ID ${id.value}. Already declared in ${previous}.`)
  }
  ids.set(id.value, filename)
}

// An initializer can only publish after all I/O succeeds. Accept a direct
// await assignment, or a staged result with an optional rejection guard.
const initializer = (fn, refs, loaders) => {
  const hint = 'Await one imported shared loader, then assign its result to returned refs.'
  if (fn.body.type !== 'BlockStatement') throw failure(fn, hint)
  if (
    fn.generator ||
    fn.typeParameters ||
    fn.params.some(p => p.type !== 'Identifier' || p.optional || !p.typeAnnotation || refs.has(p.name))
  ) {
    throw failure(fn, 'Use required typed parameters in initialize().')
  }

  const body = [...fn.body.body]
  const first = body[0]
  const direct = first?.expression?.right?.type === 'AwaitExpression'
  const temp = direct ? null : first?.declarations?.[0]
  if (
    !direct &&
    (first?.kind !== 'const' ||
      first.declarations.length !== 1 ||
      temp.id.type !== 'Identifier' ||
      temp.id.typeAnnotation ||
      refs.has(temp.id.name))
  ) {
    throw failure(first ?? fn, hint)
  }

  const awaited = direct ? first.expression.right : temp.init
  const call = awaited?.argument
  if (
    awaited?.type !== 'AwaitExpression' ||
    call?.type !== 'CallExpression' ||
    call.callee.type !== 'Identifier' ||
    !loaders.has(call.callee.name) ||
    fn.params.some(p => p.name === call.callee.name) ||
    call.typeParameters ||
    call.callee.extra?.parenthesized
  ) {
    throw failure(awaited ?? fn, hint)
  }
  if (!direct) body.shift()
  let guard
  if (body[0]?.type === 'IfStatement') {
    const stmt = body.shift()
    const result =
      stmt.consequent.type === 'BlockStatement' && stmt.consequent.body.length === 1
        ? stmt.consequent.body[0]
        : stmt.consequent
    if (stmt.alternate || result.type !== 'ReturnStatement' || result.argument?.value !== false) {
      throw failure(stmt, 'Reject invalid initialization data with if (condition) return false.')
    }
    guard = stmt.test
  }

  if (body.at(-1)?.type === 'ReturnStatement') {
    const ret = body.pop()
    if (ret.argument?.value !== true) throw failure(ret, 'Return true after successful initialization.')
  } else if (guard) {
    throw failure(fn, 'Return true after successful initialization.')
  }
  if (!body.length || (direct && body.length !== 1)) throw failure(fn, hint)
  const writes = new Map()

  for (const stmt of body) {
    const write = stmt.expression
    const left = write?.left
    const name = left?.object?.name
    if (
      write?.type !== 'AssignmentExpression' ||
      write.operator !== '=' ||
      left.type !== 'MemberExpression' ||
      left.computed ||
      left.property.name !== 'value' ||
      !refs.has(name) ||
      writes.has(name)
    ) {
      throw failure(stmt, 'Initialize each returned ref once with ref.value = result.')
    }

    if (!direct) {
      let source = write.right
      while (source.type === 'MemberExpression' && !source.computed) source = source.object
      if (source.type !== 'Identifier' || source.name !== temp.id.name) throw failure(write.right, hint)
    }

    writes.set(name, write)
  }

  return { fn, call, temp: temp?.id.name, guard, writes }
}

// Recognize the setup closure before projection so only returned browser
// functions and their exclusive imports can be removed from server builds.
export const inspectStore = (filename, program) => {
  const imports = program.body.filter(n => n.type === 'ImportDeclaration')
  const specs = imports.filter(n => n.source.value === 'pinia').flatMap(n => n.specifiers)
  const factory = specs.find(s => named(s, 'defineStore'))
  if (!factory) return

  if (!filename.startsWith('src/stores/') || filename.split('/').includes('..')) {
    throw failure(factory, 'Define shared Pinia stores in src/stores/*.go.ts.')
  }
  if (
    specs.length !== 1 ||
    factory.importKind === 'type' ||
    imports.some(n => n.source.value === 'pinia' && n.importKind === 'type')
  ) {
    throw failure(factory, 'Import defineStore as a named value from pinia.')
  }

  const statements = program.body.filter(
    n => !['ImportDeclaration', 'EmptyStatement'].includes(n.type) && !isRecordDeclaration(n.declaration ?? n),
  )
  const decl = statements[0]?.declaration
  const variable = decl?.declarations?.[0]
  const call = variable?.init
  if (
    statements.length !== 1 ||
    decl?.kind !== 'const' ||
    decl.declarations.length !== 1 ||
    variable.id.type !== 'Identifier' ||
    variable.id.typeAnnotation ||
    call?.type !== 'CallExpression' ||
    call.callee.name !== factory.local.name ||
    call.arguments.length !== 2 ||
    call.typeParameters
  ) {
    throw failure(statements[0] ?? factory, 'Export one const useNameStore = defineStore(id, setup) per store file.')
  }

  checkBinding(variable.id)
  const [id, setup] = call.arguments
  if (id.type !== 'StringLiteral' || !/^[a-zA-Z][\w-]*$/.test(id.value) || id.value in Object.prototype) {
    throw failure(id, 'Use a literal Pinia store ID starting with a letter and containing letters, digits, _ or -.')
  }
  if (
    setup.type !== 'ArrowFunctionExpression' ||
    setup.async ||
    setup.params.length ||
    setup.typeParameters ||
    setup.body.type !== 'BlockStatement'
  ) {
    throw failure(
      setup,
      'Only Pinia Setup Stores are supported.',
      'Use defineStore(id, () => { ... }) with ref and computed.',
    )
  }

  const apis = new Map()
  const loaders = new Set()

  for (const node of imports) {
    if (node.importKind === 'type') continue
    for (const spec of node.specifiers) {
      if (spec.importKind === 'type' || spec.type !== 'ImportSpecifier') continue
      if (node.source.value === 'vue') {
        apis.set(spec.local.name, spec.imported.name)
      } else if (node.source.value.startsWith('.')) {
        loaders.add(spec.local.name)
      }
    }
  }

  const body = setup.body.body.filter(n => n.type !== 'EmptyStatement')
  const ret = body.pop()
  if (ret?.type !== 'ReturnStatement' || ret.argument?.type !== 'ObjectExpression') {
    throw failure(ret ?? setup, 'Return a static object of refs, computed values and actions from the store.')
  }

  const refs = new Map()
  const getters = new Map()
  const actions = new Map()
  const names = new Set()
  const exposed = new Set()
  let init

  for (const stmt of body) {
    const item = stmt.kind === 'const' && stmt.declarations.length === 1 && stmt.declarations[0]
    const id = item ? item.id : stmt.id
    const key = id?.name
    checkBinding(id)
    const macro = clientMacro(stmt)
    if (macro) {
      if (key === 'initialize') throw failure(macro, 'Store initialization must be shared.')
      actions.set(stmt, { name: key, macro })
      exposed.add(key)
      continue
    }

    const expr = item?.init
    const fn = stmt.type === 'FunctionDeclaration' ? stmt : expr
    const shared = fn?.type === 'FunctionDeclaration' || fn?.type === 'ArrowFunctionExpression'
    if (key === 'initialize' && shared && fn.async && !id.typeAnnotation) {
      init = fn
      exposed.add(key)
      continue
    }
    if (shared || expr?.type === 'FunctionExpression') {
      throw failure(
        stmt,
        'Wrap browser actions with $clientOnly.',
        'Use const action = $clientOnly(() => { ... }) or const initialize = async (...) => { ... }.',
      )
    }

    const api = expr?.type === 'CallExpression' && apis.get(expr.callee.name)
    if (
      !key ||
      item.id.typeAnnotation ||
      !['ref', 'computed'].includes(api) ||
      expr.arguments.length !== 1 ||
      (expr.typeParameters && expr.typeParameters.params.length !== 1)
    ) {
      throw failure(stmt, 'Declare store data with const name = ref(value) or computed(() => expression).')
    }

    const symbol = field(key)
    if (
      key in Object.prototype ||
      key === 'initialize' ||
      names.has(symbol) ||
      (api === 'computed' && symbol === 'State')
    ) {
      throw failure(item.id, `Invalid or conflicting Pinia field ${key}`)
    }

    names.add(symbol)
    exposed.add(key)
    if (api === 'ref') {
      refs.set(key, expr)
    } else {
      const getter = expr.arguments[0]
      if (getter.type !== 'ArrowFunctionExpression' || getter.async || getter.params.length || getter.typeParameters) {
        throw failure(getter, 'Use a synchronous computed(() => expression) getter.')
      }
      getters.set(key, expr)
    }
  }

  // The entire setup block shares one lexical scope, including declarations
  // that appear after a getter or initializer.
  const initialize = init && initializer(init, refs, loaders)
  const calls = [...refs.values(), ...getters.values()]
  if (initialize) calls.push(initialize.call)

  for (const call of calls) {
    const name = call.callee.name
    if (exposed.has(name) || (initialize?.call === call && initialize.temp === name)) {
      throw failure(call.callee, `Store binding shadows imported ${name}.`, 'Rename the binding or alias the import.')
    }
  }

  for (const prop of ret.argument.properties) {
    if (
      prop.type !== 'ObjectProperty' ||
      !prop.shorthand ||
      prop.value.type !== 'Identifier' ||
      !exposed.delete(prop.value.name)
    ) {
      throw failure(prop, 'Return each store binding once using shorthand properties.')
    }
  }
  if (exposed.size) throw failure(ret, 'Return all store bindings for hydration. Missing ' + [...exposed].join(', '))
  if (!refs.size) throw failure(setup, 'Declare at least one state ref in a shared store.')

  return { name: variable.id.name, id, refs, getters, actions, initialize, result: ret.argument }
}

const compileState = (store, env, name, typeOf) => {
  const fields = Object.create(null)
  const schema = Object.create(null)
  const initial: string[] = []

  for (const [key, call] of store.refs) {
    const annotation = call.typeParameters?.params[0]
    const declared = annotation && typeOf(annotation, env.types)
    const value = expression(call.arguments[0], env.scope, env.models, env.imports, false, declared)
    const type = declared ?? (value.type === 'int' ? 'float64' : value.type)
    if (allows(type, 'undefined') || isLiteral(type) || type === 'function' || type.includes('_spread')) {
      throw failure(
        call,
        'Use a defined scalar, array or named record for store state. Annotate nullable refs explicitly.',
      )
    }

    fields[key] = type
    schema[key] = { field: field(key), type }
    initial.push(`${field(key)}: ${expect(value, type)},`)
  }

  if (env.models.has('*' + name)) throw failure(store.id, `Duplicate record ${name}`)
  env.models.set('*' + name, fields)
  env.declarations.push(recordCode(name, schema, env.imports))
  return { type: '*' + name, fields, initial: `&${name}{\n${initial.join('\n')}\n}` }
}

const compileInitializer = (store, env, name, state, fields, typeOf) => {
  const { fn, call, temp, guard, writes } = store.initialize
  const loader = env.scope.get(call.callee.name)
  if (
    loader?.type !== 'async' ||
    loader.query ||
    loader.result === 'void' ||
    loader.params.length !== call.arguments.length
  ) {
    throw failure(call, 'Await an imported typed shared loader returning data in initialize().')
  }

  let scope = new Map()
  const types: string[] = []
  const params = fn.params.map(p => {
    const type = typeOf(p.typeAnnotation.typeAnnotation, env.types)
    types.push(type)
    const code = 'arg' + field(p.name)
    scope.set(p.name, { type, code })
    return `${code} ${goType(type)}`
  })
  const evaluate = (node, type) => expression(node, scope, env.models, env.imports, false, type)
  const args = call.arguments.map((arg, i) => expect(evaluate(arg, loader.params[i]), loader.params[i]))
  const invoke = `${loader.code}(${['ctx', 'client', ...args].join(', ')})`
  const value = { type: loader.result, code: 'result' }
  if (temp) scope.set(temp, value)
  const lines = [`result, err := ${invoke}`, 'if err != nil { return nil, err }']
  if (guard) {
    const test = condition(guard, scope, env.models, env.imports)
    lines.push(`if ${test.code} { return nil, pinia.ErrRejected }`)
    scope = branch(scope, test.no)
  }

  lines.push(`draft := initial${name}()`)
  for (const [key, write] of writes) {
    const data = temp ? evaluate(write.right, fields[key]) : value
    lines.push(`draft.${field(key)} = ${expect(data, fields[key])}`)
  }

  env.imports.add('context')
  env.imports.add(goPackages.data)
  env.declarations
    .push(`func Initialize${name}(ctx context.Context, client *data.Client, root *pinia.Root${params.map(p => ', ' + p).join('')}) (${state}, error) {
    return pinia.Initialize(ctx, root, "${store.id.value}", func() (${state}, error) {
      ${lines.join('\n')}
      return draft, nil
    })
  }`)
  return { code: 'Initialize' + name, params: types }
}

export const compileStore = (store, env, typeOf, functionResult) => {
  const id = store.id.value
  const code = field(store.name)
  const name = /^Use[A-Z]/.test(code) ? code.slice(3) : code + 'Instance'
  const { type: state, fields, initial } = compileState(store, env, name + 'State', typeOf)
  const members = new Map()
  const scope = new Map(env.scope)
  const bind = (key, type, path, code) => {
    members.set(key, { type, path })
    scope.set(key, { ref: { type, code } })
  }

  for (const [key, type] of Object.entries(fields)) {
    bind(key, type, 'State.' + field(key), 'state.' + field(key))
  }

  const declarations = [`State ${state}`]
  const values: string[] = []

  for (const [key, call] of store.getters) {
    const fn = call.arguments[0]
    const annotation = call.typeParameters?.params[0] ?? fn.returnType?.typeAnnotation
    const declared = annotation && typeOf(annotation, env.types)
    const result = functionResult(fn, env, new Map(scope), declared)
    const type = declared ?? result.type
    if (isLiteral(type) || type === 'function' || type.includes('_spread')) {
      throw failure(fn, 'A Pinia getter must return typed presentation data.')
    }
    const symbol = field(key)
    const body = type === result.type ? resultBody(result) : 'return ' + expect(result, type)
    declarations.push(`${symbol} func() ${goType(type)}`)
    values.push(`store.${symbol} = ssr.Computed(func() ${goType(type)} { ${body} })`)
    bind(key, type, symbol + '()', 'store.' + symbol + '()')
  }

  const seed = 'Seed' + name
  const symbols = [name, code, seed, 'initial' + name]
  if (store.initialize) symbols.push('Initialize' + name)

  for (const symbol of symbols) {
    if (env.functions.has(symbol) || env.models.has('*' + symbol)) {
      throw failure(store.id, `Conflicting Pinia symbol ${symbol}.`)
    }
    env.functions.add(symbol)
  }

  env.imports.add(goPackages.pinia)
  env.declarations.push(`type ${name} struct {
  ${declarations.join('\n')}
}

func initial${name}() ${state} {
  return ${initial}
}

func ${seed}(root *pinia.Root, state ${state}) {
  pinia.Seed(root, "${id}", state)
}

func ${code}(root *pinia.Root) *${name} {
  return pinia.Use(root, "${id}", initial${name}, func(state ${state}) *${name} {
    store := &${name}{State: state}
    ${values.join('\n')}
    return store
  })
}`)
  const initialize = store.initialize && compileInitializer(store, env, name, state, fields, typeOf)
  return { type: 'storeFactory', code, storeFields: members, initialize }
}

export const bindStore = (factory, id, init, env) => {
  if (id?.type !== 'Identifier' || id.typeAnnotation || init.arguments.length || init.typeParameters) {
    throw failure(init, 'Bind the active store in setup with const store = useNameStore().')
  }

  const code = 'v' + env.declareLocalName(id.name, id)
  const binding = { type: 'store', code, store: factory.storeFields }
  env.scope.set(id.name, binding)
  env.members.set(id.name, binding)
  env.locals.push({ binding, code, rhs: `${factory.code}(&out.Pinia)` })
}

export const storeRefs = (id, init, env) => {
  const [arg] = init.arguments
  const store = arg?.type === 'Identifier' && env.scope.get(arg.name)
  if (
    !store?.store ||
    init.arguments.length !== 1 ||
    init.typeParameters ||
    id?.type !== 'ObjectPattern' ||
    id.typeAnnotation
  ) {
    throw failure(init, 'Destructure storeToRefs(store) into named bindings in setup.')
  }

  for (const prop of id.properties) {
    if (
      prop.type !== 'ObjectProperty' ||
      prop.computed ||
      prop.key.type !== 'Identifier' ||
      prop.value.type !== 'Identifier'
    ) {
      throw failure(prop, 'Use explicit storeToRefs fields without defaults or rest.')
    }

    const binding = storeMember(store, prop.key.name, prop)
    env.scope.set(prop.value.name, { ref: binding })
    env.members.set(prop.value.name, binding)
  }
}
