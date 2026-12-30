import { assetImport, assetBinding } from './template.js'
import { headModule, setupHead } from './head.js'
import {
  applicationError,
  callArguments,
  goPackages,
  bindPattern,
  importError,
  check,
  compileModule,
  condition,
  constant,
  convertRecords,
  diagnose,
  expect,
  failure,
  field,
  fieldScope,
  formatModule,
  functionResult,
  goType,
  importFormats,
  importIntegration,
  type IntegratedComponent,
  type IntegrationRegistry,
  initializer,
  localWrite,
  isLiteral,
  isNativeRecord,
  isRoutineResult,
  isRecordDeclaration,
  member,
  moduleSymbols,
  type ModelTable,
  type ModuleSymbols,
  pureFunction,
  readRecord,
  recordCode,
  record,
  resultBody,
  script,
  typeOf,
  union,
  validateSourcePath,
} from '@go-ssr/compiler/core'
import { posix as path } from 'node:path'
import { capitalize } from '@vue/shared'
import { extractIdentifiers, MagicString, parse } from 'vue/compiler-sfc'
import {
  bindOutlets,
  routeHook,
  routeHookName,
  routerPackage,
  routeTable,
  type ComponentSource,
  type Pages,
  type PreparedComponent,
} from './router.js'
import { bindStore, compileStore, storeRefs } from './pinia.js'
import { sourceFile } from './bindings.js'
import type { ServiceType } from './plugins.js'
import { boundaryGraph, checkSource, clientOnly, errorBoundary, routerModule } from './boundaries.js'
import { setupLoader, queryModule, setupQuery, suspenseQueryModule } from './colada.js'
import { compileRouteHook, compileColadaLoader } from './middleware.js'
import { loaderEdits, type TransformResult } from './transforms.js'
import { watchParts } from './safety.js'
import { asyncComponentImport } from './async-component.js'

export const registerServiceRecords = (models, services: ReadonlyMap<string, ServiceType>) => {
  for (const service of services.values()) {
    if (!service || typeof service !== 'object') continue
    if ('fields' in service) registerServiceRecords(models, service.fields)
    if ('records' in service && service.records) {
      for (const [type, fields] of service.records) models.set(type, fields)
    }
  }
}

// Keep recursive contracts in a leaf package. Both shared helpers and
// components can refer to them without importing one another.
const serviceContracts = (models: ModelTable, imports: Set<string>) => {
  const unit = sourceFile(models)
  for (const [type, fields] of models) {
    if (!isNativeRecord(type)) continue
    const schema = Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [key, { field: field(key), type: value }]),
    )
    unit.declarations.push(recordCode(type.slice(1), schema, imports))
  }
  return unit
}

const sharedModule = (filename, source, common, importer = filename) => {
  const hook = routeHook(filename)
  const middleware = hook === 'middleware'
  const api = middleware ? 'defineRouteMiddleware' : 'defineLoader'
  const declaration = `export default ${api}(async (${middleware ? 'to, from' : 'to'}) => { ... })`
  let defineHook: string | undefined
  let coladaHook: string | undefined
  let compiled = false

  const result = compileModule(filename, source, common, (node, env, exports) => {
    if (!hook && source.includes('$injections') && !env.scope.has('$injections')) {
      const services = common.services ?? common.injections?.() ?? new Map()
      if (!common.services) registerServiceRecords(env.models, services)
      env.scope.set('$injections', { type: 'pluginServices', services })
    }
    if (queryModule(node, env, exports, hook)) return true
    if (hook === 'loader' && node.type === 'ImportDeclaration' && node.source.value === 'vue-router/experimental') {
      const [spec] = node.specifiers
      check(
        node.specifiers.length === 1 &&
          spec?.type === 'ImportSpecifier' &&
          spec.imported.type === 'Identifier' &&
          spec.imported.name === 'reroute',
        'Import reroute by name',
        node,
      )
      env.scope.set(spec.local.name, { type: 'reroute' })
      return true
    }
    if (
      hook === 'loader' &&
      node.type === 'ImportDeclaration' &&
      node.source.value === 'vue-router/experimental/pinia-colada'
    ) {
      const [spec] = node.specifiers
      check(
        node.specifiers.length === 1 &&
          spec?.type === 'ImportSpecifier' &&
          spec.imported.type === 'Identifier' &&
          spec.imported.name === 'defineColadaLoader',
        'Import defineColadaLoader by name',
        node,
      )
      coladaHook = spec.local.name
      return true
    }
    if (coladaHook && (node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration')) {
      const decl = node.declaration
      const item = decl?.type === 'VariableDeclaration' && decl.declarations[0]
      const call = item ? item.init : decl
      if (call?.type === 'CallExpression' && call.callee.type === 'Identifier' && call.callee.name === coladaHook) {
        const name = item && item.id.type === 'Identifier' ? item.id.name : undefined
        const code = routeHookName(filename + (name ? '#' + name : ''))
        check(!env.functions.has(code), 'Conflicting loader name ' + code, node)
        env.functions.add(code)
        const loader = compileColadaLoader(call, code, env)
        exports.set(name ?? 'default', loader)
        if (name) env.scope.set(name, loader)
        compiled = true
        return true
      }
    }
    if (hook && node.type === 'ImportDeclaration' && node.source.value === routerModule) {
      const [spec] = node.specifiers
      if (
        hook === 'loader' &&
        node.specifiers.length === 1 &&
        spec.type === 'ImportSpecifier' &&
        spec.imported.type === 'Identifier' &&
        spec.imported.name === 'routeLocation'
      ) {
        env.scope.set(spec.local.name, { type: 'routeLocation' })
        return true
      }
      check(
        node.specifiers.length === 1 &&
          spec.type === 'ImportSpecifier' &&
          spec.imported.type === 'Identifier' &&
          spec.imported.name === api &&
          spec.importKind !== 'type' &&
          node.importKind !== 'type',
        `Import ${api} directly`,
        node,
      )
      defineHook = spec.local.name
      return true
    }

    if (hook && node.type === 'ExportDefaultDeclaration') {
      const call = node.declaration
      check(
        defineHook &&
          call.type === 'CallExpression' &&
          call.callee.type === 'Identifier' &&
          call.callee.name === defineHook &&
          !call.typeParameters &&
          call.arguments.length === 1,
        `Use ${declaration}`,
        node,
      )
      const code = routeHookName(filename)
      check(!env.functions.has(code), 'Conflicting route hook name ' + code, node)
      env.functions.add(code)
      compileRouteHook(call.arguments[0], code, env, t => typeOf(t, env.types), hook)
      compiled = true
      return true
    }

    if (node.type === 'ImportDeclaration' && (env.store || (hook && node.source.value.startsWith('.')))) {
      if (node.source.value === 'pinia' || node.source.value === 'vue') return true
      if (node.source.value === formatModule) return false
      const target = path.join(path.dirname(importer), node.source.value)
      const file = target.endsWith('.ts') ? target : target + '.ts'
      const module = env.modules.get(file) ?? env.dependency?.(file)
      check(node.specifiers.length, 'Use named imports', node)

      for (const spec of node.specifiers) {
        check(spec.type === 'ImportSpecifier' && spec.imported.type === 'Identifier', 'Use named imports', spec)
        const value = module?.get(spec.imported.name)
        const typeOnly = node.importKind === 'type' || spec.importKind === 'type'
        const hookHelper =
          hook &&
          ((middleware && value?.type === 'storeFactory') ||
            (hook === 'loader' && value?.type === 'coladaLoader') ||
            ['function', 'queryFactory', 'async'].includes(value?.type))

        if (typeOnly && typeof value === 'string') {
          env.types.set(spec.local.name, value)
        } else if (!typeOnly && hookHelper) {
          env.scope.set(spec.local.name, value)
        } else {
          throw failure(
            spec,
            hook === 'loader'
              ? 'Import a shared query, loader or presentation helper.'
              : middleware
                ? 'Import a registered store, shared query, loader or presentation helper.'
                : 'Import a record with import type. Load server data with a shared Colada query.',
          )
        }
      }

      return true
    }

    const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
    if (env.store && decl?.type === 'VariableDeclaration' && decl.kind === 'const' && decl.declarations.length === 1) {
      exports.set(env.store.name, compileStore(env.store, env, typeOf, functionResult))
      return true
    }

    return false
  })

  if (hook && !compiled) {
    throw new Error(`${filename}: ${declaration}`)
  }
  return result
}

export const transformLoaders = (
  filename,
  source,
  output = source,
  read,
  routes,
  registry?: IntegrationRegistry,
  importer = filename,
  injections?: () => ReadonlyMap<string, ServiceType>,
) => {
  const edits = loaderEdits(output, filename)
  const records = new Map()
  const modules = new Map()

  // Vite transforms one module at a time. Resolve the same typed dependencies
  // as the standalone compiler without evaluating the imported JS.
  const dependency = file => {
    if (!read || !file.startsWith('src/') || !file.endsWith('.go.ts') || routeHook(file)) return
    if (modules.has(file)) throw new Error('Circular route hook dependency ' + file)
    modules.set(file, null)
    const { source, store } = checkSource(file, read(file), 'ts', undefined, registry)
    const result = sharedModule(file, source, { ...common, ...sourceFile(records), store })
    modules.set(file, result)
    return result
  }

  const common = {
    injections,
    modules,
    dependency,
    routes,
    imports: new Set(),
    functions: new Set(),
    symbols: moduleSymbols(true),
    registry,
  }
  sharedModule(filename, source, { ...common, ...sourceFile(records), edits }, importer)
  return edits.result()
}

const readImport = (node, env, original: string) => {
  const source = node.source.value
  if (source === formatModule) return importFormats(node, env)

  if (
    importIntegration(node, env, original, (name, value) => {
      check(!Object.hasOwn(env.components, name), `Conflicting component name ${name}`, node)
      env.integrated.set(name, value)
    })
  )
    return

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
    env.children.set('ClientOnly', 'ClientOnly')
    return
  }

  if (source === errorBoundary) {
    const [spec] = node.specifiers
    check(
      node.specifiers.length === 1 &&
        spec.type === 'ImportDefaultSpecifier' &&
        spec.local.name === 'ErrorBoundary' &&
        node.importKind !== 'type' &&
        !env.components.ErrorBoundary,
      'Import the runtime default as ErrorBoundary',
    )
    env.children.set('ErrorBoundary', 'ErrorBoundary')
    return
  }

  const filename = path.join(path.dirname(env.filename), source)
  check(node.specifiers.length, 'Side-effect imports are unsupported')

  for (const spec of node.specifiers) {
    const name = spec.local.name
    const typeOnly = node.importKind === 'type' || spec.importKind === 'type'
    if (assetImport(source)) {
      check(!typeOnly && spec.type === 'ImportDefaultSpecifier', 'Import assets by default', spec)
      const binding = assetBinding(env.filename, source)
      env.scope.set(name, binding)
      env.members.set(name, binding)
      if (source.endsWith('?preload')) env.locals.push({ statement: binding.code })
      continue
    }
    if (source.endsWith('.vue')) {
      check(
        !typeOnly && /^\.\.?\//.test(source) && spec.type === 'ImportDefaultSpecifier',
        `Use a relative default import for ${name}`,
      )
      env.children.set(name, env.resolveComponent(filename, name))
      continue
    }

    check(spec.type === 'ImportSpecifier', 'Expected named imports')
    const symbol = spec.imported.name
    if (source === '@go-ssr/platform-vue') {
      if (!typeOnly && env.routes && name === symbol && ['Page', 'Layout'].includes(symbol)) {
        env.router.add(name)
        continue
      }
      throw failure(spec, 'Import Page or Layout by name in a routed app')
    }
    if (source === headModule) {
      check(
        !typeOnly && ['useHead', 'useHeadSafe', 'useSeoMeta'].includes(symbol),
        'Import an Unhead composable by name',
        spec,
      )
      env.apis.set(name, symbol)
      continue
    }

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

    if (source === '@pinia/colada') {
      check(!typeOnly && symbol === 'useQuery', 'Import useQuery from @pinia/colada in shared setup', spec)
      env.apis.set(name, symbol)
      continue
    }

    if (source === suspenseQueryModule) {
      check(!typeOnly && symbol === 'useSuspenseQuery', 'Import useSuspenseQuery in shared setup', spec)
      env.apis.set(name, symbol)
      continue
    }

    if (source === 'pinia') {
      check(!typeOnly && symbol === 'storeToRefs', 'Import storeToRefs from pinia in shared setup', spec)
      env.apis.set(name, symbol)
      continue
    }

    if (source === 'vue') {
      check(
        !typeOnly && ['computed', 'ref', 'watch', 'defineAsyncComponent'].includes(symbol),
        `Unsupported Vue API: ${symbol}`,
      )
      env.apis.set(name, symbol)
      continue
    }

    const module = env.modules.get(filename.endsWith('.ts') ? filename : filename + '.ts')
    const value = module?.get(symbol)
    check(source.startsWith('.') && value, `Unsupported import: ${symbol} from ${source}`)
    if (typeof value === 'string') {
      env.types.set(name, value)
    } else {
      check(!typeOnly, 'Cannot call a type-only import')
      env.scope.set(name, value)
      if (value.type !== 'async' && value.type !== 'queryFactory') env.members.set(name, value)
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
  if (!block || !/await|useHead|useQuery|loaders\//.test(block.content)) return
  const js = new MagicString(output)
  let prefix = '__vueGoSetup'
  while (output.includes(prefix)) prefix += '_'
  const statements = script(block.content, block.loc.start)
  const loaders = new Set<string>()
  const queries = new Set<string>()
  const suspenseQueries = new Set<string>()
  const headCalls = new Set<string>()
  for (const statement of statements) {
    if (statement.type !== 'ImportDeclaration') continue
    const hook = routeHook(path.join(path.dirname(filename), statement.source.value))
    for (const spec of statement.specifiers) {
      if (spec.type !== 'ImportSpecifier' || spec.imported.type !== 'Identifier') continue
      if (hook === 'loader') loaders.add(spec.local.name)
      if (statement.source.value === '@pinia/colada' && spec.imported.name === 'useQuery') queries.add(spec.local.name)
      if (statement.source.value === suspenseQueryModule && spec.imported.name === 'useSuspenseQuery') {
        suspenseQueries.add(spec.local.name)
      }
      if (statement.source.value === headModule && spec.imported.name === 'useHead') headCalls.add(spec.local.name)
    }
  }

  let usesSetup = false
  let usesLoader = false
  let usesQueries = false
  let usesInjected = false
  const injectedNames = new Set<string>()
  for (const statement of statements) {
    if (statement.type === 'ExpressionStatement') {
      const call = statement.expression
      if (call.type !== 'CallExpression' || call.callee.type !== 'Identifier' || !headCalls.has(call.callee.name)) {
        continue
      }

      // Evaluate props and refs inside the runtime's effect on reused pages.
      const head = call.arguments[0]
      if (head?.type === 'ObjectExpression') {
        js.appendLeft(head.start!, '() => (')
        js.appendRight(head.end!, ')')
      }
    }
    if (statement.type !== 'VariableDeclaration') continue
    for (const { id, init } of statement.declarations) {
      if (init?.type === 'Identifier' && init.name === '$injections') {
        for (const local of extractIdentifiers(id)) injectedNames.add(local.name)
      }
      if (
        id.type === 'ObjectPattern' &&
        init?.type === 'CallExpression' &&
        init.callee.type === 'Identifier' &&
        loaders.has(init.callee.name) &&
        !init.arguments.length
      ) {
        if (!usesLoader) {
          js.appendLeft(
            block.loc.start.offset,
            `import { useLoaderResult as ${prefix}Loader } from '${suspenseQueryModule}'\n`,
          )
          usesLoader = true
        }
        js.overwrite(init.start!, init.end!, `${prefix}Loader(${init.callee.name})`)
        continue
      }
      const query =
        init?.type === 'CallExpression' && init.callee.type === 'Identifier' && queries.has(init.callee.name)
      if (!query && init?.type !== 'AwaitExpression') continue
      // Query-only components still reserve a position before yielding to a sibling.
      if (!usesSetup) {
        usesSetup = true
        js.appendLeft(block.loc.start.offset, `import { useSetup as ${prefix}Use } from '@go-ssr/runtime/setup'\n`)
        js.appendLeft(statement.start!, `const ${prefix} = ${prefix}Use(${JSON.stringify(filename)})\n`)
      }

      if (init.type === 'CallExpression') {
        usesQueries = true
        js.appendLeft(init.start!, `${prefix}.query(`)
        js.appendLeft(init.end!, ')')
        continue
      }

      const call = init.argument
      if (
        call.type === 'CallExpression' &&
        call.callee.type === 'Identifier' &&
        suspenseQueries.has(call.callee.name)
      ) {
        continue
      }
      const injected =
        call.type === 'CallExpression' &&
        (call.callee.type === 'MemberExpression' ||
          (call.callee.type === 'Identifier' && injectedNames.has(call.callee.name)))
      check(
        id.type === 'Identifier' && call.type === 'CallExpression' && (call.callee.type === 'Identifier' || injected),
        'Use const value = await loader(...) in async setup',
        init,
      )
      let loader = source.slice(call.callee.start!, call.callee.end!)
      if (injected) {
        if (!usesInjected)
          js.appendLeft(
            block.loc.start.offset,
            `import { bindInjection as ${prefix}Bind } from '@go-ssr/runtime/async'\n`,
          )
        usesInjected = true
        loader = `${prefix}Bind(${loader})`
      }
      const args = call.arguments.map(arg => source.slice(arg.start!, arg.end!))
      js.overwrite(call.start!, call.end!, `${prefix}(${[JSON.stringify(id.name), loader, ...args].join(', ')})`)
    }
  }
  if (usesQueries) js.appendLeft(block.loc.end.offset, `\n;${prefix}.finishQueries()\n`)
  if (js.hasChanged()) {
    return { code: js.toString(), map: js.generateMap({ source: filename, hires: true, includeContent: true }) }
  }
}

const awaitSetup = (init, id, code, env) => {
  const call = init.argument
  const loader =
    call.type === 'CallExpression' &&
    (env.models.bindings.asyncService(call.callee, env.scope) ??
      (call.callee.type === 'Identifier' && env.scope.get(call.callee.name)))
  check(loader?.type === 'async' && !call.typeParameters, 'Await a directly imported shared loader in setup', init)
  const { result, params } = loader
  check(
    result !== 'void' && !isRoutineResult(result) && !result.includes('undefined') && !result.includes('_spread'),
    'Setup loaders must return public JSON data. Use a scalar, a named record, an array or a nullable object',
    init,
  )
  const declared = id.typeAnnotation ? typeOf(id.typeAnnotation.typeAnnotation, env.types) : result
  const resolved = convertRecords({ type: result, code: 'value' }, declared, env.models)
  check(resolved.type === declared, 'Setup annotation must match the loader result', id)
  if (!loader.injected)
    check(params.length === call.arguments.length, `Expected ${params.length} loader arguments`, call)
  const args = callArguments(
    loader,
    call.arguments,
    (node, type) => initializer(node, type, env, env.scope),
    env.imports,
  )
  env.imports.add('context')
  env.imports.add(goPackages.data)
  const context = loader.injected ? ['ctx'] : ['ctx', 'client']

  const run = `${loader.code}(${[...context, ...args].join(', ')})`
  let body = 'return ' + run
  if (declared !== result) {
    body = `value, err := ${run}
       if err != nil { return nil, err }
       return ${resolved.code}, nil`
  } else if (result.startsWith('[]')) {
    body = `value, err := ${run}
       if value == nil { value = ${result}{} }
       return value, err`
  }
  env.locals.push({
    statement: `${code} := ssr.Await(out, ${JSON.stringify(id.name)}, func(ctx context.Context, client *data.Client) (${goType(declared)}, error) {
    ${body}
  })
  if out.Err() != nil { return }
  _ = ${code}`,
  })
  const binding = constant(declared, code)
  env.scope.set(id.name, binding)
  env.members.set(id.name, binding)
}

const defineOptions = (init, name, env) => {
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
}

const setupBinding = node => {
  if (node.type === 'FunctionDeclaration') return { id: node.id, init: node }
  if (node.type === 'VariableDeclaration' && node.kind === 'const' && node.declarations.length === 1) {
    return node.declarations[0]
  }
  return { id: null, init: node.expression }
}

const setupValue = (expr, api, env, declared) => {
  if (!expr) return { type: 'undefined', code: 'nil' }
  if (api === 'computed') return functionResult(expr, env, new Map(env.scope), declared)
  return initializer(expr, declared, env, env.scope)
}

const bindSetupPattern = (id, source, env) => {
  const lines: string[] = []
  bindPattern(
    id,
    source,
    env,
    env.scope,
    (target, value) => {
      env.scope.set(target.name, value)
      env.members.set(target.name, value.ref ?? value)
    },
    { prefix: 'destructured' + env.locals.length, lines },
  )
  if (lines.length) env.locals.push({ statement: lines.join('\n') })
}

const setupDeclaration = (node, env) => {
  if (node.type === 'ThrowStatement' || node.type === 'IfStatement') {
    const guarded = node.type === 'IfStatement'
    const body = guarded ? node.consequent : node
    const statements = body.type === 'BlockStatement' ? body.body : [body]
    const [failure] = statements
    const hint = 'Use throw createError(...) directly or inside a single if branch'
    check(!node.alternate && statements.length === 1 && failure.type === 'ThrowStatement', hint, node)
    const error = applicationError(failure.argument, env.scope, env)
    check(error, hint, failure)
    const stop = `out.Fail(${error})\nreturn`
    const statement = guarded
      ? `if ${condition(node.test, env.scope, env.models, env.imports).code} {\n${stop}\n}`
      : stop
    env.locals.push({ statement })
    return
  }

  let next = 0
  const write = localWrite(node, env, {
    scope: env.scope,
    fresh: () => 'mutable' + env.locals.length + '_' + next++,
    resolve: node => typeOf(node, env.types),
    publish: (name, value) => env.members.set(name, value),
  })
  if (write !== undefined) {
    env.locals.push({ statement: write })
    return
  }

  const { id, init } = setupBinding(node)
  check(init, `Unsupported setup statement: ${node.type}`)

  const name = id?.name
  const callee = init.type === 'CallExpression' && init.callee.type === 'Identifier' && init.callee.name
  const api = env.apis.get(callee)
  if (init.type === 'Identifier' && init.name === '$injections')
    return bindSetupPattern(id, env.scope.get('$injections'), env)
  if (['useHead', 'useHeadSafe', 'useSeoMeta'].includes(api)) {
    check(!id, 'Use useHead directly in setup', node)
    return setupHead(init, env, api)
  }
  const factory = env.scope.get(callee)

  if (factory?.type === 'coladaLoader') return setupLoader(id, init, env, factory)
  if (api === 'useQuery' || init.type === 'AwaitExpression') {
    if (!env.async && !env.prefetch.length) {
      env.locals.push({ statement: `defer out.EnterSetup(${JSON.stringify(env.filename)})()` })
    }
    if (api === 'useQuery') return setupQuery(id, init, env)
  }
  check(api !== 'useSuspenseQuery', 'Await useSuspenseQuery directly in shared setup', init)
  if (init.type === 'AwaitExpression') {
    env.async = true
    const call = init.argument
    if (
      call.type === 'CallExpression' &&
      call.callee.type === 'Identifier' &&
      env.apis.get(call.callee.name) === 'useSuspenseQuery'
    ) {
      return setupQuery(id, call, env, true)
    }
  }
  if (api === 'storeToRefs') return storeRefs(id, init, env)
  if (api === 'defineAsyncComponent') {
    const imported = asyncComponentImport(init)
    const file = path.join(path.dirname(env.filename), imported.value)
    env.children.set(name, env.resolveComponent(file, name))
    return
  }
  if (factory?.type === 'storeFactory') return bindStore(factory, id, init, env)
  check(!id || id.type === 'Identifier' || !api, 'Destructure a value or a supported ref source', id)

  if (api === 'watch') {
    check(!name, 'Watch handles are unsupported')
    return immediateWatch(init, env)
  }

  if (callee === 'defineProps') {
    defineProps(init, name, env)
    if (id?.type === 'ObjectPattern') bindSetupPattern(id, { type: env.props, code: 'props' }, env)
    return
  }
  if (callee === 'defineOptions') return defineOptions(init, name, env)

  if (id && ['ArrayPattern', 'ObjectPattern'].includes(id.type) && !api) {
    const value = setupValue(init, undefined, env, undefined)
    const local = 'pattern' + env.locals.length
    env.locals.push({ statement: `${local} := ${value.code}\n_ = ${local}` })
    return bindSetupPattern(id, { type: value.type, code: local }, env)
  }
  check(name, 'Only const declarations and defineProps are allowed in setup')
  const code = 'v' + env.declareLocalName(name, id)
  if (init.type === 'AwaitExpression') return awaitSetup(init, id, code, env)

  let binding
  let rhs
  if (node.type === 'FunctionDeclaration' || init.type === 'ArrowFunctionExpression') {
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
    const imported = n => n.type === 'Identifier' && (env.children.has(n.name) || env.integrated.has(n.name))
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
    const value = setupValue(expr, api, env, declared)
    check(value.type !== 'function', 'Function aliases are unsupported')
    const type = declared ?? value.type
    check(!isLiteral(type), 'Declare a base type for a null or undefined initializer')
    rhs = expect(value, type)
    binding = constant(type, code, !api && !annotation && value)
    if (!api && init.type === 'StringLiteral') binding.literalKey = init.value
    if (api === 'ref') binding.uninitialized = value.type === 'undefined'
    if (api === 'computed') {
      binding.code += '()'
      const body = type === value.type ? resultBody(value) : 'return ' + rhs
      rhs = `ssr.Computed(func() ${goType(type)} { ${body} })`
    }
  }

  env.locals.push({ binding, code, rhs })
  env.scope.set(name, api ? { ref: binding } : binding)
  // Vue unwraps top-level refs for template expressions only.
  env.members.set(name, binding)
}

// One Go renderer per source file. Each importer can name it independently.
const componentGraph = (entries: Record<string, ComponentSource>, read?: (filename: string) => string) => {
  const sources = new Map(Object.entries(entries))
  const names = new Map<string, string>()
  const reserved = new Set(['ClientOnly', 'ErrorBoundary', 'RouterLink', 'RouterView'])

  for (const [name, { filename }] of sources) {
    if (names.has(filename)) throw new Error(`Duplicate component source: ${filename}`)
    names.set(filename, name)
  }

  const moduleDirectories = [...sources.values()]
    .filter(source => source.outputFilename && !source.filename.startsWith('src/'))
    .map(source => path.dirname(source.filename))

  const resolveComponent = (filename: string, local: string) => {
    const known = names.get(filename)
    if (known) return known
    if (!read) throw new Error(`Expected a registered component import: ${local} from ${filename}`)

    const external =
      !filename.startsWith('src/') &&
      moduleDirectories.some(directory => {
        const child = path.relative(directory, filename)
        return child !== '..' && !child.startsWith('../')
      })
    validateSourcePath(external ? 'src/' + path.basename(filename) : filename, ['vue'])
    const source = read(filename)
    const stem = path
      .basename(filename, '.go.vue')
      .split(/[-_.]+/)
      .map(capitalize)
      .join('')
    const base = /^[A-Z]/.test(stem) ? stem : 'Component' + stem
    let name = base
    let suffix = 2
    while (sources.has(name) || reserved.has(name)) name = base + suffix++

    names.set(filename, name)
    const outputFilename = external ? `src/go-ssr/components/${name}.go.vue` : filename
    sources.set(name, { filename, source, outputFilename })
    return name
  }

  return { sources, resolveComponent }
}

export const prepareScripts = (
  components: Record<string, ComponentSource>,
  modules: Record<string, string>,
  models,
  imports,
  pages: Pages | undefined,
  symbols: ModuleSymbols,
  registry: IntegrationRegistry,
  readComponent?: (filename: string) => string,
  services: ReadonlyMap<string, ServiceType> = new Map(),
) => {
  const files = new Map()
  const shared = new Map()
  const common = { imports, services, functions: new Set(), modules: shared, symbols, registry }
  const contracts = serviceContracts(models, imports)
  if (contracts.declarations.length) files.set('src/go-ssr/injections/records.go.ts', contracts)

  let routes = pages?.routes
  if (routes) {
    const unit = sourceFile(models)
    files.set('src/pages', unit)
    imports.add(routerPackage)
    unit.declarations.push(routeTable(routes, components))
  }

  type ModuleSource = {
    file: string
    source: string
    unit: ReturnType<typeof sourceFile>
  }

  const stores: (ModuleSource & { store: object })[] = []
  const hooks: (ModuleSource & { importer: string })[] = []
  const graph = boundaryGraph()

  for (const [file, original] of Object.entries(modules)) {
    const importer = pages?.hookSources?.get(file) ?? file
    const { source, store, routes: records } = checkSource(file, original, 'ts', graph, registry, importer)
    const unit = sourceFile(models)
    files.set(file, unit)
    if (records) {
      if (routes) throw new Error('Register only one route table')
      routes = records
      imports.add(routerPackage)
      unit.declarations.push(routeTable(routes, components))
    } else if (store) {
      stores.push({ file, source, store, unit })
    } else if (routeHook(file)) {
      hooks.push({ file, source, unit, importer })
    } else {
      shared.set(file, sharedModule(file, source, { ...common, ...unit }))
    }
  }

  for (const { file, source, store, unit } of stores) {
    shared.set(file, sharedModule(file, source, { ...common, ...unit, store }))
  }
  for (const { file, source, unit, importer } of hooks) {
    if (!routes) throw new Error(`${file}: route hooks require a page tree`)
    shared.set(file, sharedModule(file, source, { ...common, ...unit, routes }, importer))
  }

  const prepared: Record<string, PreparedComponent> = {}
  // Template-only compiler inputs can see explicit entries, never another file's imports.
  const globals = new Set(Object.keys(components))
  const { sources, resolveComponent } = componentGraph(components, readComponent)

  // Map iteration includes children added by readImport after browser-only code is removed.
  for (const [name, component] of sources) {
    const { source } = checkSource(component.filename, component.source, 'vue', graph, registry)
    const spec = { ...component, source, original: component.source }
    const unit = sourceFile(models)
    files.set(spec.outputFilename ?? spec.filename, unit)
    const { descriptor, errors } = parse(spec.source, { filename: spec.filename })
    if (errors.length) throw errors[0]
    const setup = descriptor.scriptSetup
    if ((descriptor.script && !spec.exportsLoaders) || (setup && (setup.lang !== 'ts' || setup.src))) {
      throw new Error(`${spec.filename}: expected inline <script setup lang="ts">`)
    }
    if (!setup) {
      prepared[name] = { ...spec, bindings: spec.bindings ?? {}, globals }
      continue
    }

    const statements = script(setup.content, setup.loc.start).filter(stmt => {
      if (!spec.macro) return true
      if (
        stmt.type === 'ExpressionStatement' &&
        stmt.expression.type === 'CallExpression' &&
        stmt.expression.callee.type === 'Identifier' &&
        stmt.expression.callee.name === 'definePage'
      ) {
        return false
      }

      if (stmt.type !== 'ImportDeclaration') return true
      const registered = spec.macro.get(stmt.specifiers[0]?.local.name)
      if (!registered) return true
      return stmt.specifiers[0]?.type === 'ImportSpecifier' && routeHook(registered) === 'loader'
    })
    const env = {
      props: undefined as string | undefined,
      inheritAttrs: undefined as boolean | undefined,
      clientOnly: false,
      async: false,
      ...common,
      ...unit,
      name,
      filename: spec.filename,
      declareLocalName: fieldScope(),
      components,
      resolveComponent,
      services,
      modules: shared,
      types: new Map(),
      scope: new Map(),
      members: new Map(),
      apis: new Map(),
      routes,
      router: new Set(),
      children: new Map<string, string>(),
      integrated: new Map<string, IntegratedComponent>(),
      selectors: new Map(),
      prefetch: [] as string[],
      head: [] as string[],
      locals: [],
    }

    const injections = { type: 'pluginServices', services }
    env.scope.set('$injections', injections)
    env.members.set('$injections', injections)
    for (const node of statements) {
      if (isRecordDeclaration(node)) {
        diagnose(
          spec.filename,
          spec.original ?? spec.source,
          () => {
            env.types.set(node.id.name, '*' + name + field(node.id.name))
          },
          node,
        )
      }
    }

    for (const node of statements) {
      diagnose(
        spec.filename,
        spec.original ?? spec.source,
        () => {
          if (node.type === 'ImportDeclaration') {
            if (!importError(node, env)) readImport(node, env, spec.original)
          } else if (isRecordDeclaration(node)) {
            readRecord(node, env)
          } else {
            setupDeclaration(node, env)
          }
        },
        node,
      )
    }

    const { props, members, locals, children, inheritAttrs, integrated } = env
    prepared[name] = {
      ...spec,
      bindings: models.get(props) ?? {},
      setup: {
        routes,
        router: env.router,
        props,
        members,
        locals,
        prefetch: env.prefetch,
        head: env.head,
        children,
        inheritAttrs,
        integrated,
        clientOnly: env.clientOnly,
        selectors: env.selectors,
        async: env.async,
      },
    }
  }

  if (routes) bindOutlets(routes, prepared)
  return { files, prepared }
}
