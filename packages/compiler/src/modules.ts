import { goPackages } from './go-imports.js'
import { diagnose, failure } from './diagnostics.js'
import { check, script, typeOf, readRecord, pureFunction, importFormats } from './functions.js'
import { compileLoader } from './loaders.js'
import { isRecordDeclaration } from './records.js'
import { baseType, field } from './types.js'

export const formatModule = '@go-ssr/runtime/format'
export const asyncModule = '@go-ssr/runtime/async'
export const dataModule = '@go-ssr/runtime/data'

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
  env.edits?.query(init, {
    params: params.map(([key]) => key),
    output,
    records: queryRecords(output, env.models),
  })
  const name = field(id.name)
  env.scope.set(id.name, { type: 'async', query: true, code: name, params: [input], result: output })
  for (const symbol of [name, name + 'Path']) {
    check(!env.functions.has(symbol) && !env.models.has('*' + symbol), `Duplicate query symbol ${symbol}`)
    env.functions.add(symbol)
  }

  for (const pkg of ['context', 'net/url', goPackages.data]) env.imports.add(pkg)
  const pairs = params.map(([key]) => `"${key}": {params.${field(key)}}`)
  env.declarations.push(`const ${name}Path = ${JSON.stringify(route.value)}

func ${name}(ctx context.Context, client *data.Client, params ${input.slice(1)}) (${output}, error) {
  return data.Get[${output.slice(1)}](ctx, client, ${name}Path, url.Values{${pairs.join(', ')}})
}`)
}

// Modules are explicitly provided by the project. Compilation never runs application code.
export const compileModule = (filename: string, source: string, common, visit?) => {
  const env = { ...common, types: new Map(), scope: new Map() }
  const exports = new Map()
  const nodes = diagnose(filename, source, () => script(source))

  for (const node of nodes) {
    diagnose(
      filename,
      source,
      () => {
        if (visit?.(node, env, exports)) return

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

        if (node.type === 'ImportDeclaration') throw failure(node, 'Unsupported shared import: ' + node.source.value)

        const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
        check(decl, 'Expected a local declaration')
        let value
        let name
        if (isRecordDeclaration(decl)) {
          name = decl.id.name
          value = readRecord(decl, env, '')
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

  return exports
}
