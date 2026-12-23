import { posix as path } from 'node:path'
import { babelParse, MagicString, parse } from 'vue/compiler-sfc'
import { condition, expect, expression, field, goType, resultBody } from './expressions.js'
import { bindOutlets, middlewareName, routeTable, type ComponentSource, type PreparedComponent } from './router.js'
import { bindStore, compileStore, storeRefs } from './pinia.js'
import { member } from './flow.js'
import { union, isLiteral, isOptional } from './types.js'
import { sourceFile } from './spread.js'
import { isRecordDeclaration, recordCode } from './records.js'
import {
  asyncModule,
  boundaryGraph,
  checkSource,
  clientOnly,
  dataModule,
  formatModule,
  routerModule,
  vuetifyModule,
} from './boundaries.js'
import { compileLoader, compileMiddleware, loaderEdits, type TransformResult } from './loaders.js'
import { variants } from './vuetify.js'
import { diagnose, failure } from './diagnostics.js'
import { setupEffects, watchParts } from './safety.js'

const check: (condition: unknown, message: string, node?) => asserts condition = (condition, message, node) => {
  if (!condition) throw failure(node, message)
}

const script = (source: string, start?: { line: number; column: number; offset: number }) => {
  const { program } = babelParse(source, {
    sourceType: 'module',
    plugins: ['typescript'],
    startLine: start?.line ?? 1,
    startColumn: (start?.column ?? 1) - 1,
    startIndex: start?.offset ?? 0,
  })
  return program.body.filter(node => node.type !== 'EmptyStatement')
}

const typeOf = (node, types: Map<string, string>): string => {
  switch (node?.type) {
    case 'TSStringKeyword':
      return 'string'
    case 'TSBooleanKeyword':
      return 'bool'
    case 'TSNumberKeyword':
      return 'float64'
    case 'TSNullKeyword':
      return 'null'
    case 'TSUndefinedKeyword':
      return 'undefined'
    case 'TSUnionType':
      return union(node.types.map(t => typeOf(t, types)))
    case 'TSTypeReference':
      if (types.has(node.typeName.name) && !node.typeParameters) return types.get(node.typeName.name)!
      break
    case 'TSTypeOperator':
      if (node.operator === 'readonly') return typeOf(node.typeAnnotation, types)
      break
    case 'TSArrayType': {
      const element = typeOf(node.elementType, types)
      check(
        !isOptional(element) && (element.startsWith('*') || ['bool', 'float64', 'string'].includes(element)),
        'Expected a scalar or record array',
      )
      return '[]' + element.replace(/^\*/, '')
    }
  }
  throw new Error(`Unsupported TypeScript type: ${node?.type ?? 'missing annotation'}`)
}

const record = (name, members, env) => {
  const { models, types, declarations } = env
  const fields = Object.create(null)
  const schema = Object.create(null)
  check(!models.has('*' + name), `Duplicate record ${name}`)

  for (const prop of members) {
    check(
      prop.type !== 'TSIndexSignature',
      'Dynamic index signatures are unsupported. Declare each field explicitly',
      prop,
    )
    check(
      prop.type === 'TSPropertySignature' && !prop.computed && prop.key.type === 'Identifier',
      'Only named data properties are supported',
    )

    const key = prop.key.name
    const type = typeOf(prop.typeAnnotation?.typeAnnotation, types)
    fields[key] = prop.optional ? union([type, 'undefined']) : type
    schema[key] = { field: field(key), type: fields[key] }
  }

  models.set('*' + name, fields)
  declarations.push(recordCode(name, schema, env.imports))
  return '*' + name
}

const readRecord = (node, env, prefix) => {
  check(!node.extends && !node.typeParameters, 'Record inheritance and generics are unsupported', node)
  const alias = node.type === 'TSTypeAliasDeclaration'
  check(!alias || node.typeAnnotation.type === 'TSTypeLiteral', 'Use an object type literal for a shared record', node)

  const name = node.id.name
  const members = alias ? node.typeAnnotation.members : node.body.body
  const type = record(prefix + field(name), members, env)
  env.types.set(name, type)
  return type
}

const singleReturn = statements => {
  const [ret, extra] = statements
  if (ret?.type === 'IfStatement' && !ret.alternate && statements.length === 2) {
    const yes =
      ret.consequent.type === 'BlockStatement' && ret.consequent.body.length === 1
        ? ret.consequent.body[0]
        : ret.consequent
    check(
      yes.type === 'ReturnStatement' && yes.argument && extra.type === 'ReturnStatement' && extra.argument,
      'Expected an early return followed by a return',
    )
    return { type: 'ConditionalExpression', test: ret.test, consequent: yes.argument, alternate: extra.argument }
  }

  check(!extra && ret?.type === 'ReturnStatement' && ret.argument, 'Expected one pure return expression')
  return ret.argument
}

// Only an inferred const can carry a condition to another use. A ref or
// computed boolean is an independent reactive value in the browser.
const constant = (type, code, inferred?) => {
  return { type, code, yes: inferred?.yes, no: inferred?.no }
}

const initializer = (node, declared, env, scope) => {
  return expression(node, scope, env.models, env.imports, false, declared)
}

const functionResult = (fn, env, scope, declared?: string) => {
  check(!fn.async && !fn.generator && !fn.typeParameters, 'Only synchronous non-generic functions are supported')
  if (fn.body.type !== 'BlockStatement') return initializer(fn.body, declared, env, scope)
  const statements = fn.body.body
  const locals: { binding: { code: string; used?: boolean }; rhs: string }[] = []
  for (const statement of statements) {
    if (statement.type !== 'VariableDeclaration') break
    const [decl] = statement.declarations
    check(
      statement.kind === 'const' && statement.declarations.length === 1 && decl.id.type === 'Identifier' && decl.init,
      'Expected one local const binding',
    )
    const annotation = decl.id.typeAnnotation?.typeAnnotation
    const explicit = annotation && typeOf(annotation, env.types)
    const value = initializer(decl.init, explicit, env, scope)
    const type = explicit ?? value.type
    check(type !== 'function' && !isLiteral(type), 'Expected a typed local value')
    const binding = constant(type, 'local' + locals.length, !annotation && value)
    scope.set(decl.id.name, binding)
    locals.push({ binding, rhs: expect(value, type) })
  }

  const result = initializer(singleReturn(statements.slice(locals.length)), declared, env, scope)
  if (!locals.length) return result
  const lines = locals.map(({ binding, rhs }) => (binding.used ? `${binding.code} := ${rhs}` : `_ = ${rhs}`))
  const branches = [...lines, resultBody(result)].join('\n')
  return { type: result.type, branches, code: `func() ${goType(result.type)} {\n${branches}\n}()` }
}

const pureFunction = (fn, env, code) => {
  const scope = new Map(env.scope)
  const params: string[] = []
  const args = fn.params.map(param => {
    check(param.type === 'Identifier' && !param.optional, 'Expected a typed parameter')
    const type = typeOf(param.typeAnnotation?.typeAnnotation, env.types)
    const arg = 'arg' + field(param.name)
    scope.set(param.name, { type, code: arg })
    params.push(type)
    return `${arg} ${goType(type)}`
  })
  const declared = fn.returnType && typeOf(fn.returnType.typeAnnotation, env.types)
  const value = functionResult(fn, env, scope, declared)
  check(value.type !== 'function', 'A presentation function must return data')
  const result = declared ?? value.type
  const body = value.type === result ? resultBody(value) : 'return ' + expect(value, result)
  const signature = `(${args.join(', ')}) ${goType(result)} {\n${body}\n}`
  return { type: 'function', code, params, result, signature }
}

// Paired functions have closed signatures. Imported JS never runs in Go.
const formats = new Map([
  ['formatNumber', { code: 'ssr.NumberString', params: ['float64'] }],
  ['formatFixed', { code: 'ssr.FormatFixed', params: ['float64', 'float64'] }],
  ['formatUTC', { code: 'ssr.FormatUTC', params: ['float64'] }],
])

const importFormats = (node, env) => {
  check(node.specifiers.length && node.importKind !== 'type', 'Expected named formatting helpers')
  for (const spec of node.specifiers) {
    const fn = formats.get(spec.imported?.name)
    check(fn && spec.importKind !== 'type', 'Unknown paired formatting helper')
    const value = { ...fn, type: 'function', result: 'string' }
    env.scope.set(spec.local.name, value)
    env.members?.set(spec.local.name, value)
  }
}

// Only an awaited call in a loader can consume an async binding.
const declareQuery = (variable, env) => {
  const { id, init } = variable
  const types = init.typeParameters?.params ?? []
  check(
    id.type === 'Identifier' &&
      !id.typeAnnotation &&
      types.length === 2 &&
      types.every(t => t.type === 'TSTypeReference'),
    'Expected defineQuery<Input, Output> with two named records',
  )
  const [input, output] = types.map(t => typeOf(t, env.types))
  const params = Object.entries(env.models.get(input))
  check(
    params.every(([, type]) => type === 'string'),
    'Query parameters must be required strings',
  )
  const [route] = init.arguments
  check(
    init.arguments.length === 1 &&
      route.type === 'StringLiteral' &&
      /^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(route.value),
    'Expected a literal local /api/ path',
  )
  const name = field(id.name)
  env.scope.set(id.name, { type: 'async', query: true, code: name, params: [input], result: output })
  for (const symbol of [name, name + 'Path']) {
    check(!env.functions.has(symbol) && !env.models.has('*' + symbol), `Duplicate query symbol ${symbol}`)
    env.functions.add(symbol)
  }
  for (const pkg of ['context', 'net/url', 'vue-go-ssr/go/data']) env.imports.add(pkg)
  const pairs = params.map(([key]) => `"${key}": {params.${field(key)}}`)
  env.declarations.push(`const ${name}Path = ${JSON.stringify(route.value)}

func ${name}(ctx context.Context, client *data.Client, params ${input.slice(1)}) (${output}, error) {
  return data.Get[${output.slice(1)}](ctx, client, ${name}Path, url.Values{${pairs.join(', ')}})
}`)
}

// Modules are explicitly provided by the project. Compilation never runs application code.
const sharedModule = (filename, source, common) => {
  const env = { ...common, types: new Map(), scope: new Map() }
  const exports = new Map()
  const middleware = filename.startsWith('src/middleware/')
  let defineMiddleware, compiled

  for (const node of script(source)) {
    diagnose(
      filename,
      source,
      () => {
        if (middleware && node.type === 'ImportDeclaration' && node.source.value === routerModule) {
          const [spec] = node.specifiers
          check(
            node.specifiers.length === 1 &&
              spec.type === 'ImportSpecifier' &&
              spec.imported.type === 'Identifier' &&
              spec.imported.name === 'defineRouteMiddleware' &&
              spec.importKind !== 'type' &&
              node.importKind !== 'type',
            'Import defineRouteMiddleware directly',
            node,
          )
          defineMiddleware = spec.local.name
          return
        }

        if (middleware && node.type === 'ExportDefaultDeclaration') {
          const call = node.declaration
          check(
            defineMiddleware &&
              call.type === 'CallExpression' &&
              call.callee.type === 'Identifier' &&
              call.callee.name === defineMiddleware &&
              !call.typeParameters &&
              call.arguments.length === 1,
            'Export default defineRouteMiddleware(async (to, from) => { ... })',
            node,
          )
          const code = middlewareName(filename)
          check(!env.functions.has(code), 'Conflicting middleware name ' + code, node)
          env.functions.add(code)
          compileMiddleware(call.arguments[0], code, env, t => typeOf(t, env.types))
          compiled = true
          return
        }

        if (node.type === 'ImportDeclaration' && (env.store || (middleware && node.source.value.startsWith('.')))) {
          if (node.source.value === 'pinia' || node.source.value === 'vue') return
          if (node.source.value === formatModule) return importFormats(node, env)
          const target = path.join(path.dirname(filename), node.source.value)
          const file = target.endsWith('.ts') ? target : target + '.ts'
          const module = env.modules.get(file) ?? env.dependency?.(file)
          check(node.specifiers.length, 'Use named imports', node)
          for (const spec of node.specifiers) {
            check(spec.type === 'ImportSpecifier' && spec.imported.type === 'Identifier', 'Use named imports', spec)
            const value = module?.get(spec.imported.name)
            const typeOnly = node.importKind === 'type' || spec.importKind === 'type'
            if (typeOnly && typeof value === 'string') env.types.set(spec.local.name, value)
            else if (!typeOnly && value?.type === 'async') env.scope.set(spec.local.name, value)
            else if (middleware && !typeOnly && ['storeFactory', 'function'].includes(value?.type))
              env.scope.set(spec.local.name, value)
            else
              throw failure(
                spec,
                middleware
                  ? 'Import a registered store, shared loader or presentation helper.'
                  : 'Import a record with import type or a shared loader for initialize().',
              )
          }
          return
        }

        if (node.type === 'ImportDeclaration' && node.source.value === asyncModule) {
          const [spec] = node.specifiers
          check(
            node.specifiers.length === 1 &&
              spec.type === 'ImportSpecifier' &&
              spec.imported.type === 'Identifier' &&
              spec.imported.name === 'Routine' &&
              spec.importKind !== 'type' &&
              node.importKind !== 'type',
            'Expected a named Routine import',
          )
          env.routine = spec.local.name
          return
        }

        if (node.type === 'ImportDeclaration' && node.source.value === formatModule) return importFormats(node, env)
        if (node.type === 'ImportDeclaration' && node.source.value === dataModule) {
          const [spec] = node.specifiers
          check(
            node.specifiers.length === 1 &&
              spec.type === 'ImportSpecifier' &&
              spec.imported.type === 'Identifier' &&
              spec.imported.name === 'defineQuery' &&
              spec.importKind !== 'type' &&
              node.importKind !== 'type',
            'Expected a named defineQuery import',
          )
          env.query = spec.local.name
          return
        }

        const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
        check(decl, 'Expected a local declaration')
        let value, name
        if (isRecordDeclaration(decl)) {
          name = decl.id.name
          value = readRecord(decl, env, '')
        } else {
          const variable =
            decl.type === 'VariableDeclaration' && decl.kind === 'const' && decl.declarations.length === 1
              ? decl.declarations[0]
              : undefined

          if (env.store && variable) {
            exports.set(env.store.name, compileStore(env.store, env, typeOf, functionResult))
            return
          }
          if (
            env.query &&
            variable?.init?.type === 'CallExpression' &&
            variable.init.callee.type === 'Identifier' &&
            variable.init.callee.name === env.query
          ) {
            check(node !== decl, 'Queries must be exported constants')
            return declareQuery(variable, env)
          }

          let fn
          if (variable && variable.id.type === 'Identifier' && variable.init?.type === 'ArrowFunctionExpression') {
            name = variable.id.name
            fn = variable.init
          } else {
            check(
              decl.type === 'FunctionDeclaration' && decl.id,
              'Expected a record type, query, presentation function or async loader',
            )
            name = decl.id.name
            fn = decl
          }
          const code = (fn.async && node !== decl ? '' : 'shared') + field(name)
          check(!env.functions.has(code) && !env.models.has('*' + code), `Duplicate shared function ${name}`)
          env.functions.add(code)

          if (fn.async) {
            const loader = compileLoader(decl, fn, name, code, env, t => typeOf(t, env.types))
            env.scope.set(name, loader)
            if (node !== decl) exports.set(name, loader)
            return
          }

          value = pureFunction(fn, env, code)
          env.scope.set(name, value)
          env.declarations.push(`func ${code}${value.signature}`)
        }

        if (node !== decl) exports.set(name, value)
      },
      node,
    )
  }

  if (middleware && !compiled) {
    throw new Error(`${filename}: export default defineRouteMiddleware(async (to, from) => { ... })`)
  }

  return exports
}

export const transformLoaders = (filename, source, output = source, read, routes) => {
  const edits = loaderEdits(output, filename)
  const records = new Map()
  const modules = new Map()

  // Vite transforms one module at a time. Resolve the same typed dependencies
  // as the standalone compiler without evaluating the imported JS.
  const dependency = file => {
    if (!read || !file.startsWith('src/') || !file.endsWith('.go.ts') || file.startsWith('src/middleware/')) return
    if (modules.has(file)) throw new Error('Circular middleware dependency ' + file)
    modules.set(file, null)
    const { source, store } = checkSource(file, read(file), 'ts')
    const result = sharedModule(file, source, { ...common, ...sourceFile(records), store })
    modules.set(file, result)
    return result
  }

  const common = { modules, dependency, routes, imports: new Set(), functions: new Set() }
  sharedModule(filename, source, { ...common, ...sourceFile(records), edits })
  return edits.result()
}

const readImport = (node, env) => {
  const source = node.source.value
  if (source === formatModule) return importFormats(node, env)

  if (source === clientOnly) {
    const [spec] = node.specifiers
    check(
      node.specifiers.length === 1 &&
        spec.type === 'ImportDefaultSpecifier' &&
        spec.local.name === 'ClientOnly' &&
        node.importKind !== 'type' &&
        !env.components.ClientOnly,
      'Import the runtime default as ClientOnly',
    )
    env.clientOnly = true
    env.children.add('ClientOnly')
    return
  }

  const filename = path.join(path.dirname(env.filename), source)
  check(node.specifiers.length, 'Side-effect imports are unsupported')
  for (const spec of node.specifiers) {
    const name = spec.local.name
    const typeOnly = node.importKind === 'type' || spec.importKind === 'type'
    if (source.endsWith('.vue')) {
      check(
        !typeOnly &&
          source.startsWith('.') &&
          spec.type === 'ImportDefaultSpecifier' &&
          env.components[name]?.filename === filename,
        `Expected a registered component import: ${name}`,
      )
      env.children.add(name)
      continue
    }

    check(spec.type === 'ImportSpecifier', 'Expected named imports')
    const symbol = spec.imported.name
    if (source === 'vue-router') {
      check(
        env.routes &&
          !typeOnly &&
          name === symbol &&
          ['RouterLink', 'RouterView'].includes(name) &&
          !env.components[name],
        'Import RouterLink or RouterView directly and register a route table',
        spec,
      )
      env.router.add(name)
      continue
    }

    if (source === 'pinia') {
      check(!typeOnly && symbol === 'storeToRefs', 'Import storeToRefs from pinia in shared setup', spec)
      env.apis.set(name, symbol)
      continue
    }

    if (source === vuetifyModule) {
      check(
        !typeOnly && name === symbol && Object.hasOwn(variants, name) && !env.components[name],
        `Unsupported native Vuetify component: ${name}`,
      )
      env.vuetify.add(name)
      continue
    }

    if (source === 'vue') {
      check(
        !typeOnly && ['computed', 'ref', 'watch', 'onErrorCaptured'].includes(symbol),
        `Unsupported Vue API: ${symbol}`,
      )
      env.apis.set(name, symbol)
      continue
    }

    const module = env.modules.get(filename.endsWith('.ts') ? filename : filename + '.ts')
    const value = module?.get(symbol)
    check(source.startsWith('.') && value, `Unsupported import: ${symbol} from ${source}`)
    if (typeof value === 'string') env.types.set(name, value)
    else {
      check(!typeOnly, 'Cannot call a type-only import')
      env.scope.set(name, value)
      if (value.type !== 'async') env.members.set(name, value)
    }
  }
}

const defineProps = (call, alias, env) => {
  const types = call.typeParameters?.params
  check(!env.props && types?.length === 1 && !call.arguments.length, 'Expected one type-only defineProps<T>()')
  const type =
    types[0].type === 'TSTypeLiteral' ? record(env.name + 'Props', types[0].members, env) : typeOf(types[0], env.types)
  check(env.models.has(type), 'defineProps requires a record')
  env.props = type
  const value = { type, code: 'props' }
  for (const [key, fieldType] of Object.entries(env.models.get(type))) {
    if (!env.members.has(key)) env.members.set(key, member(value, key, fieldType, 'props.' + field(key)))
  }
  if (alias) {
    env.scope.set(alias, value)
    env.members.set(alias, value)
  }
}

// An immediate watcher runs during setup. Lower its initial write in source
// order, before the ref can be observed. Vue owns later client updates.
const immediateWatch = (call, env) => {
  const { source, callback, write } = watchParts(call)
  const ref = env.scope.get(write.left.object.name)?.ref
  check(ref?.uninitialized && !ref.used, 'Watch must initialize an unread, undefined ref exactly once')
  let input
  if (source.type === 'Identifier') {
    input = env.scope.get(source.name)?.ref
    check(input, 'Expected a ref, computed or getter watch source')
    input.used = true
  } else {
    check(source.type === 'ArrowFunctionExpression' && !source.params.length, 'Expected a zero-argument watch getter')
    input = functionResult(source, env, new Map(env.scope))
  }

  const scope = new Map(env.scope)
  const param = callback.params[0]
  if (param) scope.set(param.name, { type: input.type, code: 'watched' })
  const value = initializer(write.right, ref.type, env, scope)
  check(!ref.used, 'An immediate watcher cannot read its own target')
  const rhs = expect(value, ref.type)
  ref.uninitialized = false
  ref.used = true
  env.locals.push({
    statement: `${ref.code} = func(watched ${goType(input.type)}) ${goType(ref.type)} { return ${rhs} }(${input.code})`,
  })
}

// Keep Vue's top-level await in the SFC so its own compiler restores
// the component instance across awaits in the browser and reference SSR.
export const transformSetup = (filename: string, source: string, output = source): TransformResult | undefined => {
  const block = parse(source, { filename }).descriptor.scriptSetup
  if (!block || !/await|onErrorCaptured/.test(block.content)) return
  const js = new MagicString(output)
  let prefix = '__vueGoSetup'
  while (output.includes(prefix)) prefix += '_'
  const statements = script(block.content, block.loc.start)
  const { capture } = setupEffects(statements)
  if (capture) {
    js.appendLeft(block.loc.start.offset, `import { captureSetup as ${prefix}Capture } from '@go-ssr/runtime/setup'\n`)
    js.appendLeft(capture.callback.start, `${prefix}Capture(${JSON.stringify(filename)}, ${capture.name}, `)
    js.appendRight(capture.callback.end, ')')
  }

  for (const statement of statements) {
    if (statement.type !== 'VariableDeclaration') continue
    for (const { id, init } of statement.declarations) {
      if (init?.type !== 'AwaitExpression') continue
      const call = init.argument
      check(
        id.type === 'Identifier' && call.type === 'CallExpression' && call.callee.type === 'Identifier',
        'Use const value = await loader(...) in async setup',
        init,
      )
      if (!js.hasChanged()) {
        js.appendLeft(block.loc.start.offset, `import { useSetup as ${prefix}Use } from '@go-ssr/runtime/setup'\n`)
        js.appendLeft(statement.start!, `const ${prefix} = ${prefix}Use(${JSON.stringify(filename)})\n`)
      }

      const args = call.arguments.map(arg => source.slice(arg.start!, arg.end!))
      js.overwrite(
        call.start!,
        call.end!,
        `${prefix}(${[JSON.stringify(id.name), call.callee.name, ...args].join(', ')})`,
      )
    }
  }
  if (js.hasChanged()) return { code: js.toString(), map: js.generateMap({ source: filename, hires: true }) }
}

const awaitSetup = (init, id, code, env) => {
  const call = init.argument
  const loader = call.type === 'CallExpression' && call.callee.type === 'Identifier' && env.scope.get(call.callee.name)
  check(loader?.type === 'async' && !call.typeParameters, 'Await a directly imported shared loader in setup', init)
  const { result, params } = loader
  check(
    result !== 'void' && !result.includes('undefined') && !result.includes('_spread'),
    'Setup loaders must return public JSON data. Use a scalar, a named record, an array or a nullable object',
    init,
  )
  check(
    !id.typeAnnotation || typeOf(id.typeAnnotation.typeAnnotation, env.types) === result,
    'Setup annotation must match the loader result',
    id,
  )
  check(params.length === call.arguments.length, `Expected ${params.length} loader arguments`, call)
  const args = params.map((type, i) => expect(initializer(call.arguments[i], type, env, env.scope), type))

  if (!env.async) {
    env.async = true
    env.locals.push({ statement: `defer out.EnterSetup(${JSON.stringify(env.filename)})()` })
  }

  const run = `${loader.code}(${['ctx', 'client', ...args].join(', ')})`
  const body = result.startsWith('[]')
    ? `value, err := ${run}
       if value == nil { value = ${result}{} }
       return value, err`
    : 'return ' + run
  env.locals.push({
    statement: `${code} := ssr.Await(out, ${JSON.stringify(id.name)}, func(ctx context.Context, client *data.Client) (${goType(result)}, error) {
    ${body}
  })
  if out.Err() != nil { return }
  _ = ${code}`,
  })
  const binding = constant(result, code)
  env.scope.set(id.name, binding)
  env.members.set(id.name, binding)
}

const setupDeclaration = (node, env) => {
  const named = node.type === 'FunctionDeclaration'
  const variable = node.type === 'VariableDeclaration' && node.kind === 'const' && node.declarations.length === 1
  const id = named ? node.id : variable ? node.declarations[0].id : null
  const init = named ? node : variable ? node.declarations[0].init : node.expression
  check(init, `Unsupported setup statement: ${node.type}`)
  const name = id?.name
  const callee = init.type === 'CallExpression' && init.callee.type === 'Identifier' && init.callee.name
  if (env.apis.get(callee) === 'storeToRefs') return storeRefs(id, init, env)
  if (env.scope.get(callee)?.type === 'storeFactory') return bindStore(env.scope.get(callee), id, init, env)
  check(!id || id.type === 'Identifier', 'Destructuring is unsupported')
  if (env.apis.get(callee) === 'onErrorCaptured') {
    check(!name && env.capture?.call === init, 'Register onErrorCaptured directly in setup', init)
    return
  }
  if (env.apis.get(callee) === 'watch') {
    check(!name, 'Watch handles are unsupported')
    return immediateWatch(init, env)
  }

  if (callee === 'defineProps') return defineProps(init, name, env)
  if (callee === 'defineOptions') {
    const options = init.arguments[0]
    const option = options?.properties?.[0]
    check(
      !name &&
        env.inheritAttrs === undefined &&
        init.arguments.length === 1 &&
        options?.properties?.length === 1 &&
        option.type === 'ObjectProperty' &&
        !option.computed &&
        option.key.name === 'inheritAttrs' &&
        option.value.type === 'BooleanLiteral',
      'Only defineOptions({ inheritAttrs: true | false }) is supported',
    )
    env.inheritAttrs = option.value.value
    return
  }

  check(name, 'Only const declarations and defineProps are allowed in setup')
  const code = 'v' + field(name)
  if (init.type === 'AwaitExpression') return awaitSetup(init, id, code, env)
  const api = env.apis.get(callee)
  let binding, rhs
  if (named || init.type === 'ArrowFunctionExpression') {
    binding = pureFunction(init, env, code)
    rhs = 'func' + binding.signature
  } else {
    let expr = init
    if (api) {
      check(
        init.arguments.length === 1 ||
          (api === 'ref' && !init.arguments.length && init.typeParameters?.params.length === 1),
        `${api} expects one argument or a typed empty ref`,
      )
      expr = init.arguments[0]
      if (api === 'computed') {
        check(expr.type === 'ArrowFunctionExpression' && !expr.params.length, 'Expected computed(() => expression)')
      }
    }

    // Keep component references out of the data model. Only the selector
    // boolean needs storage in Go. Both targets remain known to the compiler.
    const choice = api === 'computed' ? expr.body : expr
    const imported = n => n.type === 'Identifier' && (env.children.has(n.name) || env.vuetify.has(n.name))
    if (
      (!api || api === 'computed') &&
      choice?.type === 'ConditionalExpression' &&
      imported(choice.consequent) &&
      imported(choice.alternate)
    ) {
      check(!id.typeAnnotation && !init.typeParameters, 'Infer the component choice from its two imports', id)
      const test = condition(choice.test, env.scope, env.models, env.imports)
      const lazy = api === 'computed'
      const binding = { code: lazy ? code + '()' : code, yes: choice.consequent.name, no: choice.alternate.name }
      env.selectors.set(name, binding)
      env.locals.push({ binding, code, rhs: lazy ? `ssr.Computed(func() bool { return ${test.code} })` : test.code })
      return
    }

    const annotation = api ? init.typeParameters?.params[0] : id.typeAnnotation?.typeAnnotation
    const annotated = annotation && typeOf(annotation, env.types)
    const declared = expr ? annotated : union([annotated, 'undefined'])
    const value = !expr
      ? { type: 'undefined' }
      : api === 'computed'
        ? functionResult(expr, env, new Map(env.scope), declared)
        : initializer(expr, declared, env, env.scope)
    check(value.type !== 'function', 'Function aliases are unsupported')
    const type = declared ?? value.type
    check(!isLiteral(type), 'Declare a base type for a null or undefined initializer')
    rhs = expect(value, type)
    binding = constant(type, code, !api && !annotation && value)
    if (api === 'ref') binding.uninitialized = value.type === 'undefined'
    if (api === 'computed') {
      binding.code += '()'
      const body = type === value.type ? resultBody(value) : 'return ' + rhs
      rhs = `ssr.Computed(func() ${goType(type)} { ${body} })`
    }
  }

  if (name === env.capture?.name) {
    check(api === 'ref' && binding.type === 'bool', 'Expected a boolean capture flag', id)
    env.capture.code = code
  } else env.locals.push({ binding, code, rhs })
  env.scope.set(name, api ? { ref: binding } : binding)
  // Vue unwraps top-level refs for template expressions only.
  env.members.set(name, binding)
}

export const prepareScripts = (
  components: Record<string, ComponentSource>,
  modules: Record<string, string>,
  models,
  imports,
  routes,
) => {
  const files = new Map()
  const shared = new Map()
  const common = { imports, functions: new Set(), modules: shared }
  if (routes) {
    const unit = sourceFile(models)
    files.set('src/pages', unit)
    imports.add('vue-go-ssr/go/router')
    unit.declarations.push(routeTable(routes, components))
  }

  type ModuleSource = { file: string; source: string; unit: ReturnType<typeof sourceFile> }
  const stores: (ModuleSource & { store: object })[] = [],
    middleware: ModuleSource[] = [],
    graph = boundaryGraph()
  for (const [file, original] of Object.entries(modules)) {
    const { source, store, routes: records } = checkSource(file, original, 'ts', graph)
    const unit = sourceFile(models)
    files.set(file, unit)
    if (records) {
      if (routes) throw new Error('Register only one route table')
      routes = records
      imports.add('vue-go-ssr/go/router')
      unit.declarations.push(routeTable(routes, components))
    } else if (store) stores.push({ file, source, store, unit })
    else if (file.startsWith('src/middleware/')) middleware.push({ file, source, unit })
    else shared.set(file, sharedModule(file, source, { ...common, ...unit }))
  }

  for (const { file, source, store, unit } of stores) {
    shared.set(file, sharedModule(file, source, { ...common, ...unit, store }))
  }
  for (const { file, source, unit } of middleware) {
    if (!routes) throw new Error(`${file}: middleware requires a page tree`)
    sharedModule(file, source, { ...common, ...unit, routes })
  }

  const prepared: Record<string, PreparedComponent> = {}
  for (const [name, component] of Object.entries(components)) {
    const { source } = checkSource(component.filename, component.source, 'vue', graph)
    const spec = { ...component, source, original: component.source }
    const unit = sourceFile(models)
    files.set(spec.filename, unit)
    const { descriptor, errors } = parse(spec.source, { filename: spec.filename })
    if (errors.length) throw errors[0]
    const setup = descriptor.scriptSetup
    if (descriptor.script || (setup && (setup.lang !== 'ts' || setup.src))) {
      throw new Error(`${spec.filename}: expected inline <script setup lang="ts">`)
    }
    if (!setup) {
      prepared[name] = { ...spec, bindings: spec.bindings ?? {} }
      continue
    }

    const statements = script(setup.content, setup.loc.start).filter(stmt => {
      if (!spec.macro) return true
      if (
        stmt.type === 'ExpressionStatement' &&
        stmt.expression.type === 'CallExpression' &&
        stmt.expression.callee.type === 'Identifier' &&
        stmt.expression.callee.name === 'definePage'
      )
        return false
      return stmt.type !== 'ImportDeclaration' || !spec.macro.has(stmt.specifiers[0]?.local.name)
    })
    const env = {
      props: undefined as string | undefined,
      inheritAttrs: undefined as boolean | undefined,
      clientOnly: false,
      capture: setupEffects(statements).capture,
      async: false,
      ...common,
      ...unit,
      name,
      filename: spec.filename,
      components,
      modules: shared,
      types: new Map(),
      scope: new Map(),
      members: new Map(),
      apis: new Map(),
      routes,
      router: new Set(),
      children: new Set<string>(),
      vuetify: new Set(),
      selectors: new Map(),
      locals: [],
    }
    for (const node of statements) {
      diagnose(
        spec.filename,
        spec.original ?? spec.source,
        () => {
          if (node.type === 'ImportDeclaration') readImport(node, env)
          else if (isRecordDeclaration(node)) readRecord(node, env, name)
          else setupDeclaration(node, env)
        },
        node,
      )
    }

    const { props, members, locals, children, inheritAttrs, vuetify } = env
    prepared[name] = {
      ...spec,
      bindings: models.get(props) ?? {},
      setup: {
        routes,
        router: env.router,
        props,
        members,
        locals,
        children,
        inheritAttrs,
        vuetify,
        clientOnly: env.clientOnly,
        selectors: env.selectors,
        async: env.async,
        capture: env.capture?.code,
      },
    }
  }

  if (routes) bindOutlets(routes, prepared)
  return { files, prepared }
}
