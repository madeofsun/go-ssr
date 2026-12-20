import { posix as path } from 'node:path'
import { babelParse, parse } from 'vue/compiler-sfc'
import { expect, expression, field, goType, resultBody } from './expressions.mjs'

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function at(filename, node, action) {
  try {
    return action()
  } catch (error) {
    const loc = node?.loc?.start
    const location = loc ? `${filename}:${loc.line}:${loc.column + 1}` : filename
    throw new Error(`${location}: ${error.message}`, { cause: error })
  }
}

function script(source, startLine = 1) {
  const { program } = babelParse(source, { sourceType: 'module', plugins: ['typescript'], startLine })
  return program.body.filter(node => node.type !== 'EmptyStatement')
}

function typeOf(node, types) {
  switch (node?.type) {
    case 'TSStringKeyword': return 'string'
    case 'TSBooleanKeyword': return 'bool'
    case 'TSNumberKeyword': return 'float64'
    case 'TSTypeReference':
      if (types.has(node.typeName.name) && !node.typeParameters) return types.get(node.typeName.name)
      break
    case 'TSTypeOperator':
      if (node.operator === 'readonly') return typeOf(node.typeAnnotation, types)
      break
    case 'TSArrayType': {
      const element = typeOf(node.elementType, types)
      check(element.startsWith('*') || ['bool', 'float64', 'string'].includes(element), 'Expected a scalar or record array')
      return '[]' + element.replace(/^\*/, '')
    }
  }
  throw new Error(`Unsupported TypeScript type: ${node?.type ?? 'missing annotation'}`)
}

function record(name, members, env) {
  const { models, types, declarations } = env
  const fields = Object.create(null)
  const lines = []
  check(!models.has('*' + name), `Duplicate record ${name}`)
  for (const prop of members) {
    check(prop.type === 'TSPropertySignature' && !prop.computed && prop.key.type === 'Identifier',
      'Only named data properties are supported')
    const key = prop.key.name
    const type = prop.typeAnnotation?.typeAnnotation
    if (prop.optional) {
      const union = type?.type === 'TSUnionType' ? type.types.map(t => t.type).sort() : []
      check(union.join() === 'TSNullKeyword,TSStringKeyword', 'Optional fields require string | null')
      fields[key] = 'optionalString'
    } else {
      fields[key] = typeOf(type, types)
    }
    const tag = '`json:"' + key + '"`'
    lines.push(`${field(key)} ${goType(fields[key])} ${tag}`)
  }
  models.set('*' + name, fields)
  declarations.push(`type ${name} struct {\n${lines.join('\n')}\n}`)
  return '*' + name
}

function readInterface(node, env, prefix) {
  check(!node.extends && !node.typeParameters, 'Interface inheritance and generics are unsupported')
  const name = node.id.name
  const type = record(prefix + field(name), node.body.body, env)
  env.types.set(name, type)
  return type
}

function singleReturn(fn) {
  check(!fn.async && !fn.generator && !fn.typeParameters, 'Only synchronous non-generic functions are supported')
  if (fn.body.type !== 'BlockStatement') return fn.body
  const [ret, extra] = fn.body.body
  if (ret?.type === 'IfStatement' && !ret.alternate && fn.body.body.length === 2) {
    const yes = ret.consequent.type === 'BlockStatement' && ret.consequent.body.length === 1
      ? ret.consequent.body[0] : ret.consequent
    check(yes.type === 'ReturnStatement' && yes.argument && extra.type === 'ReturnStatement' && extra.argument,
      'Expected an early return followed by a return')
    return { type: 'ConditionalExpression', test: ret.test, consequent: yes.argument, alternate: extra.argument }
  }
  check(!extra && ret?.type === 'ReturnStatement' && ret.argument, 'Expected one pure return expression')
  return ret.argument
}

function pureFunction(fn, env, code) {
  const scope = new Map(env.scope)
  const params = []
  const args = fn.params.map(param => {
    check(param.type === 'Identifier' && !param.optional, 'Expected a typed parameter')
    const type = typeOf(param.typeAnnotation?.typeAnnotation, env.types)
    const arg = 'arg' + field(param.name)
    scope.set(param.name, { type, code: arg })
    params.push(type)
    return `${arg} ${goType(type)}`
  })
  const value = expression(singleReturn(fn), scope, env.models, env.imports)
  check(value.type !== 'function', 'A presentation function must return data')
  const result = fn.returnType ? typeOf(fn.returnType.typeAnnotation, env.types) : value.type
  const body = value.type === result ? resultBody(value) : 'return ' + expect(value, result)
  const signature = `(${args.join(', ')}) ${goType(result)} {\n${body}\n}`
  return { type: 'function', code, params, result, signature }
}

// Modules are explicitly provided by the project. Compilation never runs application code.
function sharedModule(filename, source, common) {
  const env = { ...common, types: new Map(), scope: new Map() }
  const exports = new Map()
  for (const node of script(source)) {
    at(filename, node, () => {
      const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : node
      check(decl, 'Expected a local declaration')
      let value, name
      if (decl.type === 'TSInterfaceDeclaration') {
        name = decl.id.name
        value = readInterface(decl, env, '')
      } else {
        const variable = decl.type === 'VariableDeclaration' && decl.kind === 'const' &&
          decl.declarations.length === 1 && decl.declarations[0]
        const arrow = variable && variable.id.type === 'Identifier' && variable.init?.type === 'ArrowFunctionExpression'
        check(arrow || decl.type === 'FunctionDeclaration', 'Only interfaces and pure functions are allowed in shared modules')
        name = arrow ? variable.id.name : decl.id.name
        const code = 'shared' + field(name)
        check(!env.functions.has(code), `Duplicate shared function ${name}`)
        env.functions.add(code)
        value = pureFunction(arrow ? variable.init : decl, env, code)
        env.scope.set(name, value)
        env.declarations.push(`func ${code}${value.signature}`)
      }
      if (node !== decl) exports.set(name, value)
    })
  }
  return exports
}

function readImport(node, env) {
  const source = node.source.value
  const filename = path.join(path.dirname(env.filename), source)
  check(node.specifiers.length, 'Side-effect imports are unsupported')
  for (const spec of node.specifiers) {
    const name = spec.local.name
    const typeOnly = node.importKind === 'type' || spec.importKind === 'type'
    if (source.endsWith('.vue')) {
      check(!typeOnly && source.startsWith('.') && spec.type === 'ImportDefaultSpecifier' && env.components[name]?.filename === filename,
        `Expected a registered component import: ${name}`)
      env.children.add(name)
      continue
    }
    check(spec.type === 'ImportSpecifier', 'Expected named imports')
    const symbol = spec.imported.name
    if (source === 'vue') {
      check(!typeOnly && ['computed', 'ref'].includes(symbol), `Unsupported Vue API: ${symbol}`)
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
      env.members.set(name, value)
    }
  }
}

function defineProps(call, alias, env) {
  const types = call.typeParameters?.params
  check(!env.props && types?.length === 1 && !call.arguments.length, 'Expected one type-only defineProps<T>()')
  const type = types[0].type === 'TSTypeLiteral'
    ? record(env.name + 'Props', types[0].members, env)
    : typeOf(types[0], env.types)
  check(env.models.has(type), 'defineProps requires a record')
  env.props = type
  for (const [key, fieldType] of Object.entries(env.models.get(type))) {
    if (!env.members.has(key)) env.members.set(key, { type: fieldType, code: 'props.' + field(key) })
  }
  if (alias) {
    const value = { type, code: 'props' }
    env.scope.set(alias, value)
    env.members.set(alias, value)
  }
}

function setupDeclaration(node, env) {
  const named = node.type === 'FunctionDeclaration'
  const variable = node.type === 'VariableDeclaration' && node.kind === 'const' && node.declarations.length === 1
  const id = named ? node.id : variable ? node.declarations[0].id : null
  const init = named ? node : variable ? node.declarations[0].init : node.expression
  check(!id || id.type === 'Identifier', 'Destructuring is unsupported')
  check(init, `Unsupported setup statement: ${node.type}`)
  const name = id?.name
  const callee = init.type === 'CallExpression' && init.callee.type === 'Identifier' && init.callee.name
  if (callee === 'defineProps') return defineProps(init, name, env)
  if (callee === 'defineOptions') {
    const options = init.arguments[0]
    const option = options?.properties?.[0]
    check(!name && env.inheritAttrs === undefined && init.arguments.length === 1 &&
      options?.properties?.length === 1 && option.type === 'ObjectProperty' && !option.computed &&
      option.key.name === 'inheritAttrs' && option.value.type === 'BooleanLiteral',
      'Only defineOptions({ inheritAttrs: true | false }) is supported')
    env.inheritAttrs = option.value.value
    return
  }
  check(name, 'Only const declarations and defineProps are allowed in setup')
  const code = 'v' + field(name)
  const api = env.apis.get(callee)
  let binding, rhs
  if (named || init.type === 'ArrowFunctionExpression') {
    binding = pureFunction(init, env, code)
    rhs = 'func' + binding.signature
  } else {
    let expr = init
    if (api) {
      check(init.arguments.length === 1, `${api} expects one argument`)
      expr = init.arguments[0]
      if (api === 'computed') {
        check(expr.type === 'ArrowFunctionExpression' && !expr.params.length, 'Expected computed(() => expression)')
        expr = singleReturn(expr)
      }
    }
    const annotation = api ? init.typeParameters?.params[0] : id.typeAnnotation?.typeAnnotation
    const declared = annotation && typeOf(annotation, env.types)
    const value = expr.type === 'ArrayExpression' && !expr.elements.length && declared?.startsWith('[]')
      ? { type: declared, code: declared + '{}' }
      : expression(expr, env.scope, env.models, env.imports)
    check(value.type !== 'function', 'Function aliases are unsupported')
    const type = declared ?? value.type
    rhs = expect(value, type)
    binding = { type, code }
  }
  env.locals.push({ binding, rhs })
  env.scope.set(name, api ? { ref: binding } : binding)
  // Vue unwraps top-level refs for template expressions only.
  env.members.set(name, binding)
}

export function prepareScripts(components, modules, models, imports) {
  const declarations = []
  const common = { models, imports, declarations, functions: new Set() }
  const shared = new Map()
  for (const [file, source] of Object.entries(modules)) {
    shared.set(file, sharedModule(file, source, common))
  }
  const prepared = {}
  for (const [name, spec] of Object.entries(components)) {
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
    const env = {
      ...common, name, filename: spec.filename, components, modules: shared,
      types: new Map(), scope: new Map(), members: new Map(), apis: new Map(),
      children: new Set(), locals: [],
    }
    for (const node of script(setup.content, setup.loc.start.line)) {
      at(spec.filename, node, () => {
        if (node.type === 'ImportDeclaration') readImport(node, env)
        else if (node.type === 'TSInterfaceDeclaration') readInterface(node, env, name)
        else setupDeclaration(node, env)
      })
    }
    const { props, members, locals, children, inheritAttrs } = env
    prepared[name] = { ...spec, bindings: models.get(props) ?? {}, setup: { props, members, locals, children, inheritAttrs } }
  }
  return { declarations, prepared }
}
