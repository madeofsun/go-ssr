import { diagnose, failure, type NativeValue, type NativeSignature } from '@go-ssr/compiler/core'
import { walkBlockDeclarations, walkFunctionParams } from '@vue/compiler-dom'
import { babelParse } from 'vue/compiler-sfc'
import { inferPluginServices } from './plugin-types.js'

const quote = JSON.stringify

const fields = (node, allowed?: string[]) => {
  if (node?.type !== 'ObjectExpression') throw failure(node, 'Expected a static plugin object')
  const result = new Map()
  for (const prop of node.properties) {
    if (prop.computed || !['ObjectMethod', 'ObjectProperty'].includes(prop.type)) {
      throw failure(prop, 'Expected static plugin fields')
    }
    const key = prop.key.name ?? prop.key.value
    if (typeof key !== 'string' || key === '__proto__' || result.has(key) || (allowed && !allowed.includes(key))) {
      throw failure(prop, `Invalid or duplicate plugin field ${key}`)
    }
    result.set(key, prop.type === 'ObjectMethod' ? prop : prop.value)
  }
  return result
}

const literal = node => {
  if (node?.type !== 'StringLiteral') throw failure(node, 'Expected a literal plugin name or hydration key')
  return quote(node.value)
}

const serviceRead = (node, ctx?: string): string | undefined => {
  const services = node.object
  if (
    ctx &&
    node.type === 'MemberExpression' &&
    !node.computed &&
    services.type === 'MemberExpression' &&
    !services.computed &&
    services.object.type === 'Identifier' &&
    services.object.name === ctx &&
    services.property.name === 'injections'
  ) {
    return node.property.name
  }
}

type Scalar = 'string' | 'bool' | 'float64'
export type ServiceType =
  | Scalar
  | { from: string }
  | { fields: Map<string, ServiceType> }
  | NativeValue
  | NativeSignature
  | { unsupported: string }
  | undefined

const scalar = (node): Scalar | undefined => {
  switch (node?.type) {
    case 'TSStringKeyword':
    case 'StringLiteral':
    case 'TemplateLiteral':
      return 'string'
    case 'TSNumberKeyword':
    case 'NumericLiteral':
      return 'float64'
    case 'TSBooleanKeyword':
    case 'BooleanLiteral':
      return 'bool'
  }
}

const serviceType = (node, ctx?: string): ServiceType => {
  if (scalar(node)) return scalar(node)
  if (node?.type === 'ObjectExpression' || node?.type === 'TSTypeLiteral') {
    const members = new Map<string, ServiceType>()
    for (const field of node.properties ?? node.members) {
      if (!field.key || field.computed) continue
      const value = field.type === 'TSPropertySignature' ? field.typeAnnotation?.typeAnnotation : field.value
      members.set(field.key.name ?? field.key.value, serviceType(value, ctx))
    }
    return { fields: members }
  }
  const from = node && serviceRead(node, ctx)
  if (from) return { from }
}

// Keep the inferred TypeScript keys. Native consumers also need a known type.
const declaredServices = (source: string) => {
  const { program } = babelParse(source, { sourceType: 'module', plugins: ['typescript'] })
  const entry = program.body.find(node => node.type === 'ExportDefaultDeclaration')?.declaration
  const plugin = entry?.type === 'CallExpression' ? entry.arguments[0] : entry
  const services = new Map<string, ServiceType>()
  if (plugin?.type !== 'ObjectExpression') return services
  const prop = plugin.properties.find(
    field =>
      field.type !== 'SpreadElement' &&
      !field.computed &&
      field.key.type === 'Identifier' &&
      field.key.name === 'setup',
  )
  if (!prop || prop.type === 'SpreadElement') return services
  const setup = prop.type === 'ObjectMethod' ? prop : prop.value
  if (
    setup.type !== 'ObjectMethod' &&
    setup.type !== 'ArrowFunctionExpression' &&
    setup.type !== 'FunctionExpression'
  ) {
    return services
  }
  const ctx = setup.params[0]?.type === 'Identifier' ? setup.params[0].name : undefined
  const body = setup.body
  const globals = new Map()
  const locals = new Map()
  const binding = node => {
    if (node?.type !== 'Identifier') return
    const inSetup = node.start >= body.start! && node.end <= body.end!
    if (inSetup && locals.has(node.name)) return locals.get(node.name)
    return globals.get(node.name)
  }
  const resolve = node => {
    if (node?.type === 'TSAsExpression' || node?.type === 'TSSatisfiesExpression') return resolve(node.expression)
    return node?.type === 'Identifier' ? binding(node)?.value : node
  }
  const register = (statements, scope) => {
    for (const statement of statements) {
      if (statement.type !== 'VariableDeclaration' || statement.kind !== 'const') continue
      for (const { id, init } of statement.declarations) {
        if (id.type !== 'Identifier') continue
        // Paired plugins can restore scalar services from dynamic hydration data.
        const annotation = id.typeAnnotation?.typeAnnotation?.type
        let type = serviceType(id.typeAnnotation?.typeAnnotation) ?? binding(init)?.type
        if (annotation === 'TSStringKeyword') type = 'string'
        if (annotation === 'TSNumberKeyword') type = 'float64'
        if (annotation === 'TSBooleanKeyword') type = 'bool'
        scope.set(id.name, { value: resolve(init), type })
      }
    }
  }
  register(program.body, globals)

  // Even bindings with no inferable type shadow outer names throughout setup.
  const declareLocal = (id: { name: string }) => locals.set(id.name, undefined)
  if (setup.type === 'FunctionExpression' && setup.id) declareLocal(setup.id)
  walkFunctionParams(setup, declareLocal)
  if (body.type === 'BlockStatement') {
    walkBlockDeclarations(body, declareLocal)
    register(body.body, locals)
  }

  const visiting = new Set()
  const collect = provided => {
    if (visiting.has(provided)) throw failure(provided, 'Circular plugin service spread')
    visiting.add(provided)
    for (const item of provided.properties) {
      if (item.type === 'SpreadElement') {
        const source = resolve(item.argument)
        if (source?.type !== 'ObjectExpression') throw failure(item, 'Spread a static object into plugin services')
        collect(source)
        continue
      }
      if (item.computed) continue
      const key = item.key.name ?? item.key.value
      if (typeof key !== 'string') continue
      const type = binding(item.value)?.type
      services.set(key, type ?? serviceType(item.type === 'ObjectMethod' ? item : resolve(item.value), ctx))
    }
    visiting.delete(provided)
  }

  const result = resolve(
    body.type === 'BlockStatement' ? body.body.find(item => item.type === 'ReturnStatement')?.argument : body,
  )
  if (result?.type !== 'ObjectExpression') return services
  for (const field of result.properties) {
    if (field.type !== 'ObjectProperty' || field.computed || (field.key.name ?? field.key.value) !== 'provide') continue
    const provided = resolve(field.value)
    if (provided?.type === 'ObjectExpression') collect(provided)
  }
  return services
}

export const pluginServicesForFiles = (
  sources: ReadonlyMap<string, string>,
  root?: URL,
  templates?: ReadonlyMap<string, string>,
) => {
  const files = new Map<string, Map<string, ServiceType>>()
  for (const [file, source] of sources) files.set(file, declaredServices(source))
  inferPluginServices(files, sources, root, templates)
  return files
}

export const pluginServices = (source: string) =>
  pluginServicesForFiles(new Map([['plugin.ts', source]])).get('plugin.ts')!

const valueCode = (node, ctx: string | undefined, locals: ReadonlyMap<string, string>): string => {
  switch (node?.type) {
    case 'NullLiteral':
      return 'nil'
    case 'StringLiteral':
    case 'BooleanLiteral':
      return quote(node.value)
    case 'NumericLiteral':
      if (Number.isFinite(node.value)) return `float64(${node.value})`
      break
    case 'ObjectExpression': {
      const pairs = [...fields(node)].map(([key, value]) => `${quote(key)}: ${valueCode(value, ctx, locals)}`)
      return `map[string]any{${pairs.join(', ')}}`
    }
    case 'ArrayExpression':
      return `[]any{${node.elements.map(item => valueCode(item, ctx, locals)).join(', ')}}`
    case 'Identifier': {
      const code = locals.get(node.name)
      if (code) return code
      break
    }
    case 'MemberExpression': {
      const service = serviceRead(node, ctx)
      if (service) return `ctx.Service(${quote(service)})`
    }
  }
  throw failure(node, 'Use literal plugin data or ctx.injections.<name>. Use a paired Go plugin for other operations.')
}

const setupCode = setup => {
  if (
    !setup ||
    !['ArrowFunctionExpression', 'ObjectMethod', 'FunctionExpression'].includes(setup.type) ||
    setup.generator ||
    (setup.kind && setup.kind !== 'method') ||
    setup.params.length > 1 ||
    setup.params.some(param => param.type !== 'Identifier' || param.typeAnnotation)
  ) {
    throw failure(setup, 'Use setup(ctx) with an inferred context')
  }
  const ctx = setup.params[0]?.name
  const body = setup.body
  const statements = body.type === 'BlockStatement' ? [...body.body] : []
  let result
  if (body.type !== 'BlockStatement') {
    result = body
  } else if (statements.at(-1)?.type === 'ReturnStatement') {
    result = statements.pop().argument
  }
  const lines: string[] = []
  const locals = new Map<string, string>()
  const objects = new Set<string>()
  for (const statement of statements) {
    if (statement.type === 'VariableDeclaration' && statement.kind === 'const') {
      for (const { id, init } of statement.declarations) {
        if (id.type !== 'Identifier') throw failure(id, 'Use a named constant in shared plugin setup')
        const local = 'local' + locals.size
        const value = valueCode(init, ctx, locals)
        lines.push(`${local} := ${value === 'nil' ? 'any(nil)' : value}`, `_ = ${local}`)
        locals.set(id.name, local)
        if (init.type === 'ObjectExpression') objects.add(id.name)
      }
      continue
    }
    const call = statement.expression
    if (
      statement.type !== 'ExpressionStatement' ||
      call.type !== 'CallExpression' ||
      call.callee.type !== 'MemberExpression' ||
      call.callee.computed ||
      !ctx ||
      call.callee.object.type !== 'Identifier' ||
      call.callee.object.name !== ctx ||
      call.arguments.length !== 2
    ) {
      throw failure(statement, 'Expected ctx.publish or ctx.afterRender in shared plugin setup')
    }
    const key = literal(call.arguments[0])
    const value = call.arguments[1]
    let code: string
    if (call.callee.property.name === 'publish') {
      code = `ctx.Publish(${key}, ${valueCode(value, ctx, locals)})`
    } else if (
      call.callee.property.name === 'afterRender' &&
      value.type === 'ArrowFunctionExpression' &&
      !value.params.length &&
      !value.async
    ) {
      code = `ctx.AfterRender(${key}, func() (any, error) { return ${valueCode(value.body, ctx, locals)}, nil })`
    } else {
      throw failure(call, 'Expected ctx.publish(key, value) or ctx.afterRender(key, () => value)')
    }
    lines.push(`if err := ${code}; err != nil { return nil, err }`)
  }
  if (result) {
    const provide = fields(result, ['provide']).get('provide')
    if (provide?.type === 'Identifier' && objects.has(provide.name)) {
      lines.push(`return ${locals.get(provide.name)}, nil`)
    } else {
      const services = [...fields(provide)].map(([key, value]) => `${quote(key)}: ${valueCode(value, ctx, locals)}`)
      lines.push(`return platform.Services{${services.join(', ')}}, nil`)
    }
  } else {
    lines.push('return nil, nil')
  }
  return `func(ctx *platform.PluginContext) (platform.Services, error) {\n${lines.join('\n')}\n}`
}

export const sharedPlugin = (file: string, source: string) =>
  diagnose(file, source, () => {
    const { program } = babelParse(source, { sourceType: 'module', plugins: ['typescript'] })
    const runtime = program.body.filter(node => node.type !== 'ImportDeclaration' || node.importKind !== 'type')
    const [declaration, entry] = runtime
    const spec = declaration?.type === 'ImportDeclaration' && declaration.specifiers[0]
    const call = entry?.type === 'ExportDefaultDeclaration' && entry.declaration
    if (
      runtime.length !== 2 ||
      declaration.type !== 'ImportDeclaration' ||
      declaration.source.value !== '@go-ssr/platform-vue' ||
      declaration.specifiers.length !== 1 ||
      !spec ||
      spec.type !== 'ImportSpecifier' ||
      spec.importKind === 'type' ||
      spec.imported.type !== 'Identifier' ||
      spec.imported.name !== 'definePlugin' ||
      !call ||
      call.type !== 'CallExpression' ||
      call.callee.type !== 'Identifier' ||
      call.callee.name !== spec.local.name ||
      call.arguments.length !== 1
    ) {
      throw failure(
        entry ?? declaration ?? program,
        'Import definePlugin and export default definePlugin({ setup(ctx) { ... } })',
      )
    }
    const config = fields(call.arguments[0], ['name', 'parallel', 'dependsOn', 'setup'])
    const options = [`Filename: ${quote(file)}`]
    if (config.has('name')) options.push('Name: ' + literal(config.get('name')))
    if (config.has('parallel')) {
      const parallel = config.get('parallel')
      if (parallel.type !== 'BooleanLiteral') throw failure(parallel, 'Expected a boolean parallel flag')
      options.push('Parallel: ' + parallel.value)
    }
    if (config.has('dependsOn')) {
      const dependencies = config.get('dependsOn')
      if (dependencies.type !== 'ArrayExpression') throw failure(dependencies, 'Use a literal dependency list')
      options.push(`DependsOn: []string{${dependencies.elements.map(literal).join(', ')}}`)
    }
    options.push('Setup: ' + setupCode(config.get('setup')))
    return `platform.Plugin{${options.join(', ')}}`
  })
