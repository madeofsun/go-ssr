import { stableFacts } from './flow.js'
import { localWrite } from './locals.js'
import { parse as babelParse } from '@babel/parser'
import { bindPattern, normalizePatternInitializers } from './patterns.js'
import { failure } from './diagnostics.js'
import { expression, resultBody } from './expressions.js'
import { field, goType, expect, union, isLiteral, isOptional } from './types.js'
import { fieldScope } from './symbols.js'
import type { RecordFields, SourceFile } from './spread.js'
import { recordCode, type RecordField } from './records.js'

export const check: (condition: unknown, message: string, node?) => asserts condition = (condition, message, node) => {
  if (!condition) throw failure(node, message)
}

type ScriptStart = {
  line: number
  column: number
  offset: number
}

export const script = (source: string, start?: ScriptStart): ReturnType<typeof babelParse>['program']['body'] => {
  const { program } = babelParse(source, {
    sourceType: 'module',
    plugins: ['typescript'],
    startLine: start?.line ?? 1,
    startColumn: (start?.column ?? 1) - 1,
    startIndex: start?.offset ?? 0,
  })
  normalizePatternInitializers(program)
  return program.body.filter(node => node.type !== 'EmptyStatement')
}

export const typeOf = (node, types: Map<string, string>): string => {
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

export type RecordEnvironment = Pick<SourceFile, 'models' | 'declarations'> & {
  types: Map<string, string>
  imports: Set<string>
}

type Statement = ReturnType<typeof script>[number]
type TypeLiteral = Extract<
  Extract<Statement, { type: 'TSTypeAliasDeclaration' }>['typeAnnotation'],
  { type: 'TSTypeLiteral' }
>

export const record = (name: string, members: TypeLiteral['members'], env: RecordEnvironment) => {
  const { models, types, declarations } = env
  const declare = fieldScope()
  const fields: RecordFields = Object.create(null)
  const schema: Record<string, RecordField> = Object.create(null)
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
    schema[key] = { field: declare(key, prop.key), type: fields[key] }
  }

  models.set('*' + name, fields)
  declarations.push(recordCode(name, schema, env.imports))
  return '*' + name
}

export const readRecord = (node, env: RecordEnvironment, prefix: string, symbol?: string) => {
  check(!node.extends && !node.typeParameters, 'Record inheritance and generics are unsupported', node)
  const alias = node.type === 'TSTypeAliasDeclaration'
  check(!alias || node.typeAnnotation.type === 'TSTypeLiteral', 'Use an object type literal for a shared record', node)

  const name = node.id.name
  const members = alias ? node.typeAnnotation.members : node.body.body
  const type = record(symbol ?? prefix + field(name), members, env)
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

// Only an inferred const can carry a condition to another use.
export const constant = (type, code, inferred?) => {
  return { type, code, yes: stableFacts(inferred?.yes), no: stableFacts(inferred?.no) }
}

export const initializer = (node, declared, env, scope) => {
  return expression(node, scope, env.models, env.imports, false, declared)
}

export const functionResult = (fn, env, scope, declared?: string) => {
  check(!fn.async && !fn.generator && !fn.typeParameters, 'Only synchronous non-generic functions are supported')
  if (fn.body.type !== 'BlockStatement') return initializer(fn.body, declared, env, scope)
  const statements = fn.body.body
  const locals: (() => string)[] = []
  let next = 0
  for (const statement of statements) {
    const write = localWrite(statement, env, {
      scope,
      fresh: () => 'mutable' + next++,
      resolve: node => typeOf(node, env.types),
    })
    if (write !== undefined) {
      locals.push(() => write)
      continue
    }
    if (statement.type !== 'VariableDeclaration') break
    const [decl] = statement.declarations
    check(
      statement.kind === 'const' && statement.declarations.length === 1 && decl.init,
      'Expected one local const binding',
    )
    const annotation = decl.id.typeAnnotation?.typeAnnotation
    const explicit = annotation && typeOf(annotation, env.types)
    const value = initializer(decl.init, explicit, env, scope)
    const type = explicit ?? value.type
    check(type !== 'function' && !isLiteral(type), 'Expected a typed local value')
    const binding = constant(type, 'local' + locals.length, !annotation && value)
    if (decl.init.type === 'StringLiteral') Object.assign(binding, { literalKey: decl.init.value })
    if (decl.id.type === 'Identifier') scope.set(decl.id.name, binding)
    else {
      Object.assign(binding, { used: true })
      bindPattern(decl.id, binding, env, scope, (target, value) => scope.set(target.name, value))
    }
    const rhs = expect(value, type)
    locals.push(() => ('used' in binding && binding.used ? `${binding.code} := ${rhs}` : `_ = ${rhs}`))
  }

  const result = initializer(singleReturn(statements.slice(locals.length)), declared, env, scope)
  if (!locals.length) return result
  const lines = locals.map(emit => emit())
  const branches = [...lines, resultBody(result)].join('\n')
  return { type: result.type, branches, code: `func() ${goType(result.type)} {\n${branches}\n}()` }
}

export type FunctionBinding = {
  type: 'function'
  code: string
  params: string[]
  result: string
  minArgs?: number
  needsBuffer?: boolean
  signature: string
}

export const pureFunction = (fn, env, code: string): FunctionBinding => {
  const declare = fieldScope()
  const scope = new Map(env.scope)
  let needsBuffer = false
  scope.set('$renderContext', {
    use: () => {
      needsBuffer = true
    },
  })
  const params: string[] = []
  let minArgs = 0
  const defaults: string[] = []
  const args = fn.params.map((param, index) => {
    const fallback = param.type === 'AssignmentPattern'
    const target = fallback ? param.left : param
    check(['Identifier', 'ObjectPattern', 'ArrayPattern'].includes(target.type), 'Expected a typed parameter')
    const annotation = target.typeAnnotation?.typeAnnotation
    let type = annotation && typeOf(annotation, env.types)
    if (!type && fallback) {
      const inferred = initializer(param.right, undefined, env, scope)
      type = inferred.type === 'int' ? 'float64' : inferred.type
    }
    check(type, 'Expected a typed parameter', target)
    const arg = target.type === 'Identifier' ? 'arg' + declare(target.name, target) : 'pattern' + index
    if (fallback || target.optional) type = union([type, 'undefined'])
    else minArgs = index + 1
    bindPattern(param, { type, code: arg }, env, scope, (id, value) => {
      if (fallback) {
        const code = 'default' + defaults.length
        defaults.push(`${code} := ${value.code}
_ = ${code}`)
        scope.set(id.name, { type: value.type, code })
      } else {
        scope.set(id.name, value)
      }
    })
    params.push(type)
    return `${arg} ${goType(type)}`
  })
  const declared = fn.returnType && typeOf(fn.returnType.typeAnnotation, env.types)
  const value = functionResult(fn, env, scope, declared)
  check(value.type !== 'function', 'A presentation function must return data')
  const result = declared ?? value.type
  const body = value.type === result ? resultBody(value) : 'return ' + expect(value, result)
  if (needsBuffer) args.unshift('out *ssr.Buffer')
  const signature = `(${args.join(', ')}) ${goType(result)} {\n${[...defaults, body].join('\n')}\n}`
  return { type: 'function', code, params, minArgs, result, signature, needsBuffer }
}

// Paired functions have closed signatures. Imported JS never runs in Go.
const formats = new Map([
  ['formatNumber', { code: 'ssr.NumberString', params: ['float64'] }],
  ['formatFixed', { code: 'ssr.FormatFixed', params: ['float64', 'float64'] }],
  ['formatUTC', { code: 'ssr.FormatUTC', params: ['float64'] }],
])

export const importFormats = (node, env) => {
  check(node.specifiers.length && node.importKind !== 'type', 'Expected named formatting helpers')
  for (const spec of node.specifiers) {
    const fn = formats.get(spec.imported?.name)
    check(fn && spec.importKind !== 'type', 'Unknown paired formatting helper')
    const value = { ...fn, type: 'function', result: 'string' }
    env.scope.set(spec.local.name, value)
    env.members?.set(spec.local.name, value)
  }
}
