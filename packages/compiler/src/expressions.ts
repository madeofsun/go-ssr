import {
  baseType,
  expect,
  type ExpressionResult,
  type TypedValue,
  field,
  goType,
  isArray,
  isLiteral,
  isOptional,
  isRecord,
  isRoutineResult,
  resultValue,
  optionalScalar,
  union,
} from './types.js'
import { branch, logical, member, predicate, presence } from './flow.js'
import { arrayValue, objectValue, convertRecord } from './spread.js'
import { failure, located } from './diagnostics.js'
import { goPackages } from './go-imports.js'

type Callable = ExpressionResult & {
  type: 'function'
  minArgs?: number
  params: string[]
  result: string
}

export const callArguments = (target, args, evaluate, imports) => {
  const count = target.params.length
  if (args.length < (target.minArgs ?? count) || args.length > count) {
    throw new Error(`Unsupported function or argument count for ${target.code}`)
  }
  return target.params.map((type, i) => {
    if (i >= args.length) return 'nil'
    const value = evaluate(args[i], type)
    if (isOptional(type) && !isRecord(type) && !isOptional(value.type) && !isLiteral(value.type))
      imports.add(goPackages.ssr)
    return expect(value, type)
  })
}

const isCallable = (value: ExpressionResult): value is Callable =>
  value.type === 'function' && 'params' in value && 'result' in value

export const isAsyncRoutineMethod = (name: string) => ['parallel', 'sleep', 'withTimeout', 'result'].includes(name)

export const contextAccess = Symbol('routine context read')
const filterDepth = Symbol('nested filter depth')

// Carry the outcome through the same branch facts as optional field guards.
// The tokens belong to the result binding, so a guard cannot unlock another call.
const outcome = (owner, ok: boolean) => member(owner, ok ? 'success' : 'failure', 'bool', owner.code + '.OK')

export const errorCode = (node, scope, models, imports) => {
  if (node?.type === 'Identifier') {
    const binding = scope.get(node.name)
    if (binding?.type === 'caught') return binding.code
  }
  if (node?.type !== 'MemberExpression' || node.computed || node.property.name !== 'error') return
  const owner = expression(node.object, scope, models, imports)
  if (!isRoutineResult(owner.type)) return
  if (!scope.has(outcome(owner, false))) throw failure(node, 'Check !result.ok before reading result.error')
  return owner.code + '.Err'
}

export const display = (value: TypedValue, imports: Set<string>): string => {
  if (optionalScalar(value.type)) return `ssr.OptionalText(${value.code})`
  if (isLiteral(value.type)) return '""'
  if (value.type === 'int' || value.type === 'bool') imports.add('strconv')

  switch (value.type) {
    case 'string':
      return value.code
    case 'bool':
      return `strconv.FormatBool(${value.code})`
    case 'int':
      return `strconv.Itoa(${value.code})`
    case 'float64':
      return `ssr.NumberString(${value.code})`
    default:
      throw new Error(`Cannot interpolate ${value.type}`)
  }
}

// Keep the branches separate so the unused side never runs (e.g. filter).
export const resultBody = (value: ExpressionResult): string => {
  return value.branches ?? `return ${value.code}`
}

// In a condition JS tests the truthiness of && and ||. In a value position
// those operators return an operand, so only boolean operands are safe here.
export const condition = (node, scope, models, imports: Set<string>): ExpressionResult => {
  return predicate(expression(node, scope, models, imports, true))
}

export const expression = (
  node,
  scope,
  models,
  imports: Set<string>,
  asCondition = false,
  declared?: string,
): ExpressionResult => {
  try {
    const value = evaluate(node, scope, models, imports, asCondition, declared)
    if (
      declared &&
      value.type?.startsWith('*') &&
      baseType(value.type) !== baseType(declared) &&
      models.has(baseType(declared)) &&
      (value.type.startsWith('*_spread') || value.type.startsWith('*struct{') || declared.startsWith('*struct{'))
    ) {
      return convertRecord(value, declared, models)
    }
    return value
  } catch (error) {
    throw located(error, node)
  }
}

const conditionalType = (yes: string, no: string) => {
  if ([yes, no].some(type => isLiteral(type) || isOptional(type) || isRoutineResult(type))) return union([yes, no])
  return no === 'float64' ? no : yes
}

const evaluate = (
  node,
  scope,
  models,
  imports: Set<string>,
  asCondition: boolean,
  declared?: string,
): ExpressionResult => {
  const sub = (child, hint?: string) => expression(child, scope, models, imports, false, hint)
  const test = child => condition(child, scope, models, imports)
  const read = binding => scope.get(binding) ?? binding

  switch (node.type) {
    case 'TSNonNullExpression':
      throw new Error('Unsupported non-null assertion. Guard the value before reading it')
    case 'NullLiteral':
      return { type: 'null', code: 'nil' }
    case 'Identifier':
      if (scope.has(node.name)) {
        const binding = scope.get(node.name)
        if (binding.type === 'caught') {
          throw new Error('Caught errors may only be rethrown or checked with a Routine error predicate')
        }
        if (binding.type === 'async') {
          throw failure(
            node,
            `Immediately await ${node.name}(...) inside a shared async loader.`,
            'Call the loader directly. To run it in a group, use an async () => await load(...) callback.',
          )
        }
        if (binding.type === 'outerContext') {
          throw failure(
            node,
            'Cannot capture a parent context. The child can be cancelled independently.',
            'Read Routine.CTX().cancelled inside the task.',
          )
        }
        if (binding.type === 'context' || binding.type === 'routine') {
          throw failure(
            node,
            'A routine context cannot escape its loader.',
            'Pass data to the next loader. The compiler forwards the active context automatically.',
          )
        }

        models.bindings?.readBinding(binding, node)
        binding.used = true
        return read(binding)
      }
      if (node.name === 'undefined') return { type: 'undefined', code: 'nil' }
      throw new Error(`Unknown identifier ${node.name}`)
    case 'ArrayExpression':
      return arrayValue(node, sub, models, declared)
    case 'ObjectExpression':
      return objectValue(node, sub, models, declared)
    case 'StringLiteral':
      return { type: 'string', code: JSON.stringify(node.value) }
    case 'BooleanLiteral':
      return { type: 'bool', code: String(node.value) }
    case 'NumericLiteral':
      if (Number.isSafeInteger(node.value)) return { type: 'int', code: String(node.value) }
      if (Number.isFinite(node.value)) return { type: 'float64', code: `float64(${node.value})` }
      break
    case 'OptionalMemberExpression': {
      if (node.computed || !node.optional) break
      const value = sub(node.object)
      const owner = value.original ?? value
      const base = baseType(owner.type)
      const key = node.property.name
      if (!isOptional(owner.type)) throw new Error('Expected an optional value before ?.')
      let member
      if (key === 'length' && (isArray(base) || base === 'string')) {
        member = { type: 'int', code: isArray(base) ? 'len(*value)' : 'ssr.StringLen(*value)' }
      } else {
        const type = models.get(base)?.[key]
        if (!type) throw new Error(`Unknown field ${base}.${key}`)
        member = { type, code: 'value.' + field(key) }
      }

      const type = union([member.type, 'undefined'])
      return {
        type,
        code: `func() ${goType(type)} { value := ${owner.code}; if value == nil { return nil }; return ${expect(member, type)} }()`,
      }
    }
    case 'MemberExpression': {
      if (node.computed) {
        if (!models.bindings?.computedProperty) break
        const property = models.bindings.computedProperty(sub(node.object), node.property, sub)
        if (property) return read(property)
        break
      }
      const key = node.property.name
      if (
        key === 'SSR' &&
        node.object.type === 'MemberExpression' &&
        !node.object.computed &&
        node.object.property.name === 'env' &&
        node.object.object.type === 'MetaProperty' &&
        node.object.object.meta.name === 'import'
      ) {
        return { type: 'bool', code: 'true' }
      }
      if (
        scope.has(contextAccess) &&
        (node.object.type === 'Identifier'
          ? scope.get(node.object.name)?.type === 'context'
          : scope.get(contextAccess)(node.object))
      ) {
        if (key !== 'cancelled') throw new Error('Only the read-only context.cancelled flag is supported')
        return { type: 'bool', code: '(routine.Err(ctx) != nil)' }
      }

      const resolved = models.bindings?.resolveMember(node, key, scope)
      if (resolved) return read(resolved)

      const owner = sub(node.object)
      const { type, code } = owner
      if (isRoutineResult(type)) {
        if (key === 'ok') {
          return { type: 'bool', code: code + '.OK', yes: [outcome(owner, true)], no: [outcome(owner, false)] }
        }
        if (key !== 'value') throw new Error('Use result.error only to rethrow or check a failed result')
        if (!scope.has(outcome(owner, true))) throw new Error('Check result.ok before reading result.value')
        if (resultValue(type) === 'void') throw new Error('A void result has no value')
        return read(member(owner, key, resultValue(type), code + '.Value'))
      }
      if (type === 'pattern' && 'members' in owner) {
        const value = (owner.members as Map<string, any>).get(key)
        if (!value) throw failure(node, 'Unknown rest field ' + key)
        return read(value)
      }
      const property = models.bindings?.property(owner, key)
      if (property) return read(property)
      if (key === 'length') {
        if (isArray(type)) return { type: 'int', code: `len(${code})` }
        if (type === 'string') return { type: 'int', code: `ssr.StringLen(${code})` }
      }

      const fields = models.get(type)
      if (!fields || !Object.hasOwn(fields, key)) throw new Error(`Unknown field ${type}.${key}`)
      const target = code.startsWith('&') ? code.slice(1) : code
      return read(member(owner, key, fields[key], `${target}.${field(key)}`))
    }
    case 'CallExpression': {
      const fn = node.callee
      if (fn.type === 'Identifier' && scope.get(fn.name)?.type === 'async') {
        throw failure(
          node,
          `Immediately await ${fn.name}(...). Pending calls cannot outlive their scope.`,
          scope.get(fn.name).result === 'void'
            ? `Use await ${fn.name}(...) as a standalone statement.`
            : `Use const value = await ${fn.name}(...) or return await ${fn.name}(...).`,
        )
      }

      if (fn.object?.type === 'Identifier' && scope.get(fn.object.name)?.type === 'routine') {
        if (isAsyncRoutineMethod(fn.property.name)) {
          throw failure(
            node,
            `Immediately await Routine.${fn.property.name}(...). Pending calls cannot outlive their scope.`,
            `Use await ${fn.object.name}.${fn.property.name}(...) inside a shared async loader.`,
          )
        }

        if (fn.property.name === 'CTX') {
          throw failure(
            node,
            'A routine context cannot escape its loader.',
            `Read ${fn.object.name}.CTX().cancelled inside the loader.`,
          )
        }
      }

      if (
        fn.type === 'MemberExpression' &&
        !fn.computed &&
        fn.object.type === 'Identifier' &&
        scope.get(fn.object.name)?.type === 'routine' &&
        ['isCancelled', 'isTimeout', 'isParallelError'].includes(fn.property.name)
      ) {
        const [arg] = node.arguments
        const error = errorCode(arg, scope, models, imports)
        if (!error || node.arguments.length !== 1 || node.typeParameters) {
          throw new Error(`Routine.${fn.property.name} requires one caught error or guarded result.error`)
        }
        if (fn.property.name === 'isParallelError') {
          imports.add(goPackages.routine)
          return { type: 'bool', code: `(${error} == routine.ErrParallel)` }
        }
        imports.add('errors')
        const kind = fn.property.name === 'isCancelled' ? 'Canceled' : 'DeadlineExceeded'
        return { type: 'bool', code: `errors.Is(${error}, context.${kind})` }
      }

      if (fn.type === 'MemberExpression' && !fn.computed && fn.property.name === 'includes') {
        const list = sub(fn.object)
        if (list.type !== '[]string' || node.typeParameters || node.arguments.length !== 1) {
          throw new Error('includes requires a string array and one string argument')
        }
        const item = expect(sub(node.arguments[0]), 'string')
        imports.add('slices')
        return { type: 'bool', code: `slices.Contains(${list.code}, ${item})` }
      }

      if (fn.type === 'MemberExpression' && !fn.computed && fn.property.name === 'filter') {
        const list = sub(fn.object)
        const [callback] = node.arguments
        if (
          !isArray(list.type) ||
          node.arguments.length !== 1 ||
          callback?.type !== 'ArrowFunctionExpression' ||
          callback.async ||
          callback.params.length !== 1 ||
          callback.params[0].type !== 'Identifier'
        ) {
          throw new Error('filter requires an array of records and a synchronous predicate')
        }

        const inner = new Map(scope)
        if (!models.has('*' + list.type.slice(2))) throw new Error('filter requires an array of records')
        // A shadowing parameter can leave scope.size unchanged.
        const depth = scope.get(filterDepth) ?? 0
        inner.set(filterDepth, depth + 1)
        const item = { type: '*' + list.type.slice(2), code: 'item' + depth }
        inner.set(callback.params[0].name, item)
        const check = condition(callback.body, inner, models, imports)
        const keep = `func(${item.code} ${item.type}) bool { return ${check.code} }`
        return { type: list.type, code: `ssr.Filter(${list.code}, ${keep})` }
      }

      if (fn.type !== 'Identifier' && !models.bindings?.callable(fn, scope)) {
        throw failure(
          node,
          'Unsupported expression: CallExpression. The compiler cannot verify the effects of this call.',
          'Use a named pure helper with a checked implementation or move this call into platform code.',
        )
      }

      const target = sub(fn)
      if (!isCallable(target) || node.typeParameters) {
        throw new Error(`Unsupported function or argument count for ${target.code}`)
      }

      const args = callArguments(target, node.arguments, sub, imports)
      if ('needsBuffer' in target && target.needsBuffer) {
        scope.get('$renderContext')?.use(node)
        args.unshift('out')
      }
      const code = `${target.code}(${args.join(', ')})`
      if (target.code === 'ssr.FormatFixed') {
        return { type: target.result, code, write: `out.Fixed(${args.join(', ')})` }
      }
      return { type: target.result, code }
    }
    case 'AwaitExpression':
      throw failure(
        node,
        'Nested await is unsupported in a shared expression.',
        'Use a separate const initializer, then read the result in the expression.',
      )
    case 'ConditionalExpression': {
      const guard = test(node.test)
      const yes = expression(node.consequent, branch(scope, guard.yes), models, imports, asCondition, declared)
      const no = expression(node.alternate, branch(scope, guard.no), models, imports, asCondition, declared)
      const type = conditionalType(yes.type, no.type)
      if (type === 'function') break
      const branches = `if ${guard.code} { return ${expect(yes, type)} }; return ${expect(no, type)}`
      return { type, branches, code: `func() ${goType(type)} { ${branches} }()` }
    }
    case 'TemplateLiteral': {
      const parts: string[] = []
      for (const [i, part] of node.quasis.entries()) {
        if (part.value.cooked) parts.push(JSON.stringify(part.value.cooked))
        if (node.expressions[i]) {
          const value = sub(node.expressions[i])
          if (optionalScalar(value.type)) {
            parts.push(`ssr.StringValue(${value.code})`)
          } else if (isLiteral(value.type)) {
            parts.push(JSON.stringify(value.type))
          } else {
            parts.push(display(value, imports))
          }
        }
      }

      return { type: 'string', code: parts.join(' + ') || '""' }
    }
    case 'UnaryExpression':
      if (node.operator === '!') {
        const guard = test(node.argument)
        return { type: 'bool', code: `!(${guard.code})`, yes: guard.no, no: guard.yes }
      }
      if (node.operator === '-') {
        return { type: 'float64', code: `-ssr.Number(${expect(sub(node.argument), 'float64')})` }
      }
      break
    case 'LogicalExpression': {
      if (node.operator === '&&' || node.operator === '||') {
        const left = asCondition ? test(node.left) : sub(node.left)
        expect(left, 'bool')
        const inner = branch(scope, node.operator === '&&' ? left.yes : left.no)
        const right = (asCondition ? condition : expression)(node.right, inner, models, imports)
        expect(right, 'bool')
        return logical(left, node.operator, right)
      }

      const value = sub(node.left)
      const left = value.original ?? value
      const base = baseType(left.type)
      const right =
        isArray(base) && node.right.type === 'ArrayExpression' && !node.right.elements.length
          ? { type: base, code: base + '{}' }
          : sub(node.right)
      if (isLiteral(left.type)) return right
      if (!isOptional(left.type)) throw new Error('Expected an optional value before ??')
      const type = union([base, right.type])
      const helper = isOptional(type) || isRecord(type) ? 'CoalesceOptional' : 'Coalesce'
      return { type, code: `ssr.${helper}(${left.code}, func() ${goType(type)} { return ${expect(right, type)} })` }
    }
    case 'BinaryExpression': {
      const op = node.operator
      const left = sub(node.left)
      const right = sub(node.right)
      if (['===', '!=='].includes(op) && [left, right].some(v => isLiteral(v.type) || isOptional(v.type))) {
        let test
        if (isLiteral(left.type) && isLiteral(right.type)) {
          test = String(left.type === right.type)
        } else {
          if (isLiteral(left.type) || isLiteral(right.type)) {
            const [literal, other] = isLiteral(left.type) ? [left, right] : [right, left]
            const declared = other.original ?? other
            if (!isOptional(declared.type) || !declared.type.split('|').includes(literal.type)) {
              throw new Error(`Cannot compare ${other.type} with ${literal.type}`)
            }
            return presence(declared, op === '!==')
          } else {
            const type = union([left.type, right.type])
            optionalScalar(type)
            test = `ssr.Equal(${expect(left, type)}, ${expect(right, type)})`
          }
        }

        return { type: 'bool', code: op === '===' ? test : '!' + test }
      }

      if (op === '+' && left.type === 'string') {
        return { type: 'string', code: `(${left.code} + ${expect(right, 'string')})` }
      }
      if (
        ['int', 'float64'].includes(left.type) &&
        ['int', 'float64'].includes(right.type) &&
        ['+', '-', '*', '/', '===', '!==', '<', '>', '<=', '>='].includes(op)
      ) {
        const arithmetic = ['+', '-', '*', '/'].includes(op)
        const numeric = arithmetic || left.type !== right.type ? 'float64' : left.type
        const operator = op.length === 3 ? op.slice(0, 2) : op
        const a = expect(left, numeric)
        const code = `(${arithmetic ? 'ssr.Number(' + a + ')' : a} ${operator} ${expect(right, numeric)})`

        // Force JS rounding before Go can fuse a product with a later add or subtract.
        return { type: arithmetic ? 'float64' : 'bool', code: op === '*' ? 'float64' + code : code }
      }

      if (['===', '!=='].includes(op) && ['bool', 'string'].includes(left.type)) {
        const code = `(${left.code} ${op.slice(0, 2)} ${expect(right, left.type)})`
        // Only a literal fixes which outcome of the other operand is true.
        if (node.left.type === 'BooleanLiteral' || node.right.type === 'BooleanLiteral') {
          const [literal, guard] = node.left.type === 'BooleanLiteral' ? [node.left, right] : [node.right, left]
          const same = literal.value === (op === '===')
          return { type: 'bool', code, yes: same ? guard.yes : guard.no, no: same ? guard.no : guard.yes }
        }
        return { type: 'bool', code }
      }
      break
    }
  }
  throw new Error(`Unsupported expression: ${node.type} ${node.operator ?? ''}`.trim())
}
