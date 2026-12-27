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

type QueryContract = {
  params: string[]
  output: string
  records: Record<string, Record<string, string>>
}

type ModuleContext = Omit<RecordEnvironment, 'types'> & {
  functions: Set<string>
  symbols: ModuleSymbols
  registry?: IntegrationRegistry
  exportHelpers?: boolean
  edits?: { query(call: object, contract: QueryContract): void }
}

type ModuleEnvironment = ModuleContext & {
  filename: string
  scope: Map<string, FunctionBinding | AsyncBinding>
  types: Map<string, string>
  routine?: string
  resultType?: string
  query?: string
}

// Only ship the records reachable from this query's output. Array element
// types use Go value names while individual records use pointer names.
const queryRecords = (output: string, models: { get(name: string): Record<string, string> | undefined }) => {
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

  visit(output)
  return records
}

// Only an awaited call in a loader can consume an async binding.
const declareQuery = (variable, env: ModuleEnvironment) => {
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
  const fields = env.models.get(input)
  check(fields && env.models.has(output), 'Expected named query records', id)
  const params = Object.entries(fields)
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
  env.edits?.query(init, {
    params: params.map(([key]) => key),
    output,
    records: queryRecords(output, env.models),
  })
  const name = env.symbols.declare(env.filename, field(id.name), id, true)
  const pathName = env.symbols.declare(env.filename, field(id.name) + 'Path', id, true)
  env.scope.set(id.name, { type: 'async', query: true, code: name, params: [input], result: output })
  for (const symbol of [name, pathName]) {
    check(!env.functions.has(symbol) && !env.models.has('*' + symbol), `Duplicate query symbol ${symbol}`)
    env.functions.add(symbol)
  }

  for (const pkg of ['context', 'net/url', goPackages.data]) env.imports.add(pkg)
  const pairs = params.map(([key]) => `"${key}": {params.${field(key)}}`)
  env.declarations.push(`const ${pathName} = ${JSON.stringify(route.value)}

func ${name}(ctx context.Context, client *data.Client, params ${input.slice(1)}) (${output}, error) {
  return data.Get[${output.slice(1)}](ctx, client, ${pathName}, url.Values{${pairs.join(', ')}})
}`)
}

// Modules are explicitly provided by the project. Compilation never runs application code.
export const compileModule = (filename: string, source: string, common: ModuleContext, visit?) => {
  const env: ModuleEnvironment = { ...common, filename, types: new Map(), scope: new Map() }
  const exports = new Map()
  const nodes = diagnose(filename, source, () => script(source))

  for (const node of nodes) {
    diagnose(
      filename,
      source,
      () => {
        if (visit?.(node, env, exports)) return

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
          const external = node !== decl
          const symbol = env.symbols.declare(filename, (external ? '' : 'local') + field(name), decl.id, external)
          value = readRecord(decl, env, '', symbol)
        } else {
          const variable =
            decl.type === 'VariableDeclaration' && decl.kind === 'const' && decl.declarations.length === 1
              ? decl.declarations[0]
              : undefined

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
