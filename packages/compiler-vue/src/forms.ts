import { display, expect } from './expressions.js'
import { baseType, isLiteral, isOptional } from './types.js'

const calls = (node, name) => node?.type === 'CallExpression' && node.callee.name === name

// Only interpret model-specific helpers emitted by Vue's SSR compiler.
export const forms = (value, imports) => {
  const isChoices = v => ['[]string', '[]bool', '[]float64'].includes(v.type)

  const model = v => {
    if (['string', 'bool', 'int', 'float64'].includes(v.type)) return `ssr.Scalar(${v.code})`
    if (isChoices(v)) return `ssr.Choices(${v.code})`
    throw new Error(`Unsupported form model type ${v.type}`)
  }

  const option = node => {
    if (node.type === 'NullLiteral') return '"null"'
    if (node.type === 'Identifier' && node.name === 'undefined') return '"undefined"'
    return display(value(node), imports)
  }

  const flag = node => {
    if (calls(node, '_ssrLooseEqual')) {
      const [left, right] = node.arguments
      const v = value(left)
      if (isChoices(v)) throw new Error('Expected a scalar radio or true-value model')
      return `${model(v)}.Matches(${option(right)})`
    }

    if (
      node.type === 'ConditionalExpression' &&
      node.test.callee?.object?.name === 'Array' &&
      node.test.callee.property.name === 'isArray' &&
      calls(node.consequent, '_ssrLooseContain')
    ) {
      const [left, right] = node.consequent.arguments
      const v = value(left)
      if (isChoices(v)) return `ssr.Contains(${v.code}, ${option(right)})`
      if (calls(node.alternate, '_ssrLooseEqual')) return `${model(v)}.Matches(${option(right)})`
      return `${model(v)}.IncludeChecked()`
    }

    const v = value(node)
    if (isLiteral(v.type)) return 'false'
    if (isOptional(v.type) && baseType(v.type) === 'bool') return `ssr.OptionalFlag(${v.code})`
    return expect(v, 'bool')
  }

  const dynamic = ([kind, bound, choice, trueValue]) => {
    const type = kind.type === 'NullLiteral' ? '""' : expect(value(kind), 'string')
    const extra = trueValue ? `, ${option(trueValue)}` : ''
    return `out.DynamicModel(${type}, ${model(value(bound))}, ${option(choice)}${extra})`
  }

  // A root input may inherit its type/value. Vue evaluates merged props once
  // into a temporary and then applies ssrGetDynamicModelProps to that object.
  const merged = (node, temps, inputs) => {
    const [assign, merge] = node.expressions
    const name = assign.left?.name
    const helper = merge.arguments?.[1]
    if (
      node.expressions.length !== 2 ||
      assign.operator !== '=' ||
      !temps.has(name) ||
      !calls(merge, '_mergeProps') ||
      merge.arguments[0].name !== name ||
      !calls(helper, '_ssrGetDynamicModelProps') ||
      helper.arguments[0].name !== name
    ) {
      throw new Error('Unsupported merged form binding')
    }
    return `ssr.ModelAttrs(${inputs(assign.right)}, ${model(value(helper.arguments[1]))})`
  }

  return { flag, dynamic, merged }
}
