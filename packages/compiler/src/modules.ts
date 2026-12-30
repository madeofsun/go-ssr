import { importError } from './app-error.js'
import type { FunctionBinding, RecordEnvironment } from './functions.js'
import type { AsyncBinding } from './loaders.js'
import type { ModuleSymbols } from './symbols.js'
import { importIntegration, type IntegrationRegistry } from './integrations.js'
import { goPackages } from './go-imports.js'
import { diagnose, failure } from './diagnostics.js'
import { check, script, typeOf, readRecord, pureFunction, importFormats } from './functions.js'
import { compileLoader } from './loaders.js'
import { isRecordDeclaration } from './records.js'
import { baseType, field } from './types.js'

export const formatModule = '@go-ssr/runtime/format'
export const asyncModule = '@go-ssr/runtime/async'
export const dataModule = '@go-ssr/runtime/data'

type EndpointContract = {
  params: string[]
  input?: string
  output: string
  records: Record<string, Record<string, string>>
}

type ModuleContext = Omit<RecordEnvironment, 'types'> & {
  functions: Set<string>
  symbols: ModuleSymbols
  registry?: IntegrationRegistry
  exportHelpers?: boolean
  edits?: { endpoint(call: object, contract: EndpointContract, method?: 'GET' | 'POST'): void }
}

type ModuleEnvironment = ModuleContext & {
  filename: string
  scope: Map<string, FunctionBinding | AsyncBinding>
  types: Map<string, string>
  routine?: string
  resultType?: string
  endpoints: Map<string, 'defineQuery' | 'defineMutation'>
}

// Only ship the records reachable from the endpoint. Array element
// types use Go value names while individual records use pointer names.
const endpointRecords = (roots: string[], models: { get(name: string): Record<string, string> | undefined }) => {
  const records: Record<string, Record<string, string>> = {}
  const visit = (name: string) => {
    const fields = models.get(name)
    if (!fields || Object.hasOwn(records, name)) return
    records[name] = fields
    for (const type of Object.values(fields)) {
      const base = baseType(type)
      visit(base.startsWith('[]') ? '*' + base.slice(2) : base)
    }
  }

  for (const root of roots) visit(root)
  return records
}

const queryMethod = (options): 'GET' | 'POST' => {
  if (!options) return 'GET'

  const property = options.properties?.[0]
  check(
    options.type === 'ObjectExpression' &&
      options.properties.length === 1 &&
      property.type === 'ObjectProperty' &&
      !property.computed &&
      property.key.type === 'Identifier' &&
      property.key.name === 'method' &&
      property.value.type === 'StringLiteral' &&
      (property.value.value === 'GET' || property.value.value === 'POST'),
    'Use a literal { method: "GET" } or { method: "POST" } for a query',
    options,
  )
  return property.value.value
}

const declareEndpoint = (variable, env: ModuleEnvironment, api: 'defineQuery' | 'defineMutation') => {
  const { id, init } = variable
  const types = init.typeParameters?.params ?? []
  check(
    id.type === 'Identifier' &&
      !id.typeAnnotation &&
      types.length === 2 &&
      types.every(t => t.type === 'TSTypeReference'),
    `Expected ${api}<Input, Output> with two named records`,
  )
  const [input, output] = types.map(t => typeOf(t, env.types))
  const fields = env.models.get(input)
  check(fields && env.models.has(output), 'Expected named endpoint records', id)

  const isQuery = api === 'defineQuery'
  const [route, options] = init.arguments
  check(
    init.arguments.length <= (isQuery ? 2 : 1) &&
      route?.type === 'StringLiteral' &&
      /^\/api\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(route.value),
    'Expected a literal local /api/ path',
  )
  const method = isQuery ? queryMethod(options) : undefined
  const params = method === 'GET' ? Object.entries(fields) : []
  check(
    params.every(([, type]) => type === 'string'),
    'Query parameters must be required strings',
  )

  env.edits?.endpoint(
    init,
    {
      params: params.map(([key]) => key),
      ...(method === 'GET' ? {} : { input }),
      output,
      records: endpointRecords(method === 'GET' ? [output] : [input, output], env.models),
    },
    method,
  )

  const pathName = env.symbols.declare(env.filename, field(id.name) + 'Path', id, true)
  check(!env.functions.has(pathName) && !env.models.has('*' + pathName), `Duplicate endpoint symbol ${pathName}`)
  env.functions.add(pathName)
  env.declarations.push(`const ${pathName} = ${JSON.stringify(route.value)}`)

  // Mutations expose the path to the host without creating a Go callable.
  if (!isQuery) return

  const name = env.symbols.declare(env.filename, field(id.name), id, true)
  check(!env.functions.has(name) && !env.models.has('*' + name), `Duplicate query symbol ${name}`)
  env.functions.add(name)
  env.scope.set(id.name, { type: 'async', query: true, code: name, params: [input], result: output })
  env.imports.add('context')
  env.imports.add(goPackages.data)

  let run = `data.Post[${output.slice(1)}](ctx, client, ${pathName}, params)`
  if (method === 'GET') {
    env.imports.add('net/url')
    const pairs = params.map(([key]) => `"${key}": {params.${field(key)}}`)
    run = `data.Get[${output.slice(1)}](ctx, client, ${pathName}, url.Values{${pairs.join(', ')}})`
  }
  env.declarations
    .push(`func ${name}(ctx context.Context, client *data.Client, params ${input.slice(1)}) (${output}, error) {
  return ${run}
}`)
}

// Modules are explicitly provided by the project. Compilation never runs application code.
export const compileModule = (filename: string, source: string, common: ModuleContext, visit?) => {
  const env: ModuleEnvironment = { ...common, filename, types: new Map(), scope: new Map(), endpoints: new Map() }
  const exports = new Map()
  const nodes = diagnose(filename, source, () => script(source))

  // A field may refer to this record or to a later record in the same file.
  for (const node of nodes) {
    const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
    if (!decl || !isRecordDeclaration(decl)) continue
    diagnose(
      filename,
      source,
      () => {
        const external = node !== decl
        const name = (external ? '' : 'local') + field(decl.id.name)
        const symbol = env.symbols.declare(filename, name, decl.id, external)
        env.types.set(decl.id.name, '*' + symbol)
      },
      decl,
    )
  }

  for (const node of nodes) {
    diagnose(
      filename,
      source,
      () => {
        if (visit?.(node, env, exports) || importError(node, env)) return

        if (node.type === 'ImportDeclaration' && node.source.value === asyncModule) {
          check(node.specifiers.length, 'Expected a named Routine import')
          for (const spec of node.specifiers) {
            check(
              spec.type === 'ImportSpecifier' && spec.imported.type === 'Identifier',
              'Expected a named Routine import',
              spec,
            )
            const typeOnly = spec.importKind === 'type' || node.importKind === 'type'
            if (typeOnly && spec.imported.name === 'RoutineResult' && !env.resultType) {
              env.resultType = spec.local.name
              continue
            }
            check(
              !typeOnly && spec.imported.name === 'Routine' && !env.routine,
              'Expected a named Routine import',
              spec,
            )
            env.routine = spec.local.name
          }
          return
        }

        if (node.type === 'ImportDeclaration' && node.source.value === formatModule) return importFormats(node, env)
        if (node.type === 'ImportDeclaration' && node.source.value === dataModule) {
          check(node.specifiers.length, 'Expected a named defineQuery or defineMutation import')
          for (const spec of node.specifiers) {
            check(
              spec.type === 'ImportSpecifier' &&
                spec.imported.type === 'Identifier' &&
                (spec.imported.name === 'defineQuery' || spec.imported.name === 'defineMutation') &&
                spec.importKind !== 'type' &&
                node.importKind !== 'type',
              'Expected a named defineQuery or defineMutation import',
              spec,
            )
            env.endpoints.set(spec.local.name, spec.imported.name)
          }
          return
        }

        if (node.type === 'ImportDeclaration') {
          if (importIntegration(node, env, source)) return
          throw failure(node, 'Unsupported shared import: ' + node.source.value)
        }

        const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
        check(decl, 'Expected a local declaration')
        let value
        let name
        if (isRecordDeclaration(decl)) {
          name = decl.id.name
          value = readRecord(decl, env)
        } else {
          const variable =
            decl.type === 'VariableDeclaration' && decl.kind === 'const' && decl.declarations.length === 1
              ? decl.declarations[0]
              : undefined

          const endpoint =
            variable?.init?.type === 'CallExpression' &&
            variable.init.callee.type === 'Identifier' &&
            env.endpoints.get(variable.init.callee.name)
          if (endpoint) {
            check(node !== decl, 'Queries and mutations must be exported constants')
            return declareEndpoint(variable, env, endpoint)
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

          const external = node !== decl && (fn.async || !!env.exportHelpers)
          const identifier = variable?.id ?? fn.id!
          const code = env.symbols.declare(filename, (external ? '' : 'shared') + field(name), identifier, external)
          check(!env.functions.has(code) && !env.models.has('*' + code), `Duplicate shared function ${name}`)
          env.functions.add(code)

          if (fn.async) {
            const loader = compileLoader(decl, fn, name, code, env, t => typeOf(t, env.types))
            env.scope.set(name, loader)
            if (node !== decl) exports.set(name, loader)
            return
          }

          value = pureFunction(fn, env, code)
          if (value.needsBuffer) env.imports.add(goPackages.ssr)
          env.scope.set(name, value)
          env.declarations.push(`func ${code}${value.signature}`)
        }

        if (node !== decl) exports.set(name, value)
      },
      node,
    )
  }

  return exports
}
