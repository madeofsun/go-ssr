import {
  baseType,
  branch,
  condition,
  display,
  expect,
  expression,
  field,
  isLiteral,
  optionalScalar,
  recordFields,
} from '@go-ssr/compiler/core'
import { isBooleanAttr, propsToAttrMap } from '@vue/shared'
import { forms } from './forms.js'

const quote = JSON.stringify

const literal = (type, fields) => {
  return fields.length < 2 ? `${type}{${fields.join('')}}` : `${type}{\n${fields.join(',\n')},\n}`
}

export const properties = object => {
  if (object.type !== 'ObjectExpression') throw new Error('Expected explicit props')
  return object.properties.map(prop => {
    if (prop.type !== 'ObjectProperty' || prop.computed) throw new Error('Unsupported dynamic prop')
    return [prop.key.name ?? prop.key.value, prop.value]
  })
}

const bindingEntries = node => {
  // Enumerate array-index keys first, in JS order, at compile time.
  const entries: Record<string, { type: string }> = Object.create(null)

  for (const [key, expr] of properties(node)) {
    if (key === '__proto__' || Object.hasOwn(entries, key)) {
      throw new Error(`Unsupported or duplicate class/style key ${key}`)
    }
    entries[key] = expr
  }

  return Object.entries(entries)
}

// ssrRenderAttr takes a final name, including case-sensitive SVG names.
// Only ssrRenderAttrs converts a props object to HTML attribute names.
export const attrName = (key, direct = false) => {
  const lower = key.toLowerCase()
  if (lower === 'classname') throw new Error('Use class or :class instead of className')
  if (
    !/^(?:(?:xml|xlink):)?[a-z][a-z0-9-]*$/.test(lower) ||
    lower.startsWith('on') ||
    ['innerhtml', 'textcontent'].includes(lower)
  ) {
    throw new Error(`Unsupported attribute ${key}`)
  }

  if (direct) return key
  return Object.hasOwn(propsToAttrMap, key) ? propsToAttrMap[key] : lower
}

// Vue treats hidden as a flag for numbers and booleans. Strings such as
// "until-found" must survive unchanged, including through a wrapper.
export const isHiddenFlag = (name: string, type: string) =>
  name === 'hidden' && ['bool', 'int', 'float64'].includes(baseType(type))

// Class/style values stay unescaped until the final HTML write.
export const attributes = (scope, models, imports) => {
  const value = node => expression(node, scope, models, imports)
  const stringValue = (node, v) => {
    if (node.optionalKey && v.type === 'string|undefined') return '*' + v.code
    return expect(v, 'string')
  }
  const flag = node => condition(node, scope, models, imports).code
  const simpleObject = node =>
    node.type === 'ObjectExpression' && !node.properties.some(p => p.type === 'SpreadElement')

  const recordBinding = (record, kind) => {
    const fields = recordFields(models, record.type)
    const parts = Object.entries(fields).map(([key, type]) => {
      const v = { type, code: 'data.' + field(key) }
      if (kind === 'class') {
        const test = type === 'bool|undefined' ? `ssr.OptionalFlag(${v.code})` : expect(v, 'bool')
        return `ssr.ClassIf(${quote(key)}, ${test})`
      }
      if (!['string', 'float64'].includes(type)) throw new Error(`Unsupported CSS value for ${key}`)
      return `{Name: ${quote(key)}, Value: ${display(v, imports)}}`
    })
    const result = kind === 'class' ? `ssr.Classes(${parts.join(', ')})` : literal('ssr.Style', parts)
    const type = kind === 'class' ? 'string' : 'ssr.Style'
    return `func() ${type} { data := ${record.code}; ${parts.length ? '' : '_ = data;'} return ${result} }()`
  }

  const classes = node => {
    if (node.type === 'SpreadElement') return `ssr.Classes(${expect(value(node.argument), '[]string')}...)`
    if (node.type === 'ArrayExpression') {
      return `ssr.Classes(${node.elements.map(classes).join(', ')})`
    }

    if (simpleObject(node)) {
      const parts = bindingEntries(node).map(([key, expr]) => `ssr.ClassIf(${quote(key)}, ${flag(expr)})`)
      return `ssr.Classes(${parts.join(', ')})`
    }

    if (node.type === 'LogicalExpression' && node.operator === '&&') {
      const guard = condition(node.left, scope, models, imports)
      const right = attributes(branch(scope, guard.yes), models, imports).classes(node.right)
      return `func() string { if ${guard.code} { return ${right} }; return "" }()`
    }

    if (node.type === 'NullLiteral' || node.type === 'BooleanLiteral') return '""'
    const v = value(node)
    if (models.has(v.type)) return recordBinding(v, 'class')
    if (v.type === '[]string') return `ssr.Classes(${v.code}...)`
    return `ssr.ClassString(${stringValue(node, v)})`
  }

  const style = node => {
    if (
      node.type === 'ConditionalExpression' &&
      node.consequent.type === 'NullLiteral' &&
      node.alternate.type === 'ObjectExpression'
    ) {
      const entries = properties(node.alternate)
      if (entries.length === 1 && entries[0][0] === 'display' && entries[0][1].value === 'none') {
        return `ssr.Show(${flag(node.test)})`
      }
    }
    if (node.type === 'ArrayExpression') {
      return `ssr.MergeStyle(${node.elements.map(style).join(', ')})`
    }

    if (simpleObject(node)) {
      const fields = bindingEntries(node).map(([key, expr]) => {
        if (expr.type === 'NullLiteral' || expr.type === 'BooleanLiteral') {
          return `{Name: ${quote(key)}, Omit: true}`
        }
        const v = value(expr)
        if (!['string', 'int', 'float64'].includes(v.type)) throw new Error(`Unsupported CSS value for ${key}`)
        return `{Name: ${quote(key)}, Value: ${display(v, imports)}}`
      })
      return literal('ssr.Style', fields)
    }

    if (node.type === 'NullLiteral') return 'nil'
    const v = value(node)
    if (models.has(v.type)) return recordBinding(v, 'style')
    return `ssr.ParseStyle(${stringValue(node, v)})`
  }

  const styleText = node => {
    // Vue writes a single string unchanged on a non-merged element.
    if (node.type === 'NullLiteral') return '""'
    if (
      node.type === 'ArrayExpression' ||
      node.type === 'ObjectExpression' ||
      (node.type === 'ConditionalExpression' && node.consequent.type === 'NullLiteral')
    ) {
      return style(node) + '.String()'
    }

    const v = value(node)
    return models.has(v.type) ? recordBinding(v, 'style') + '.String()' : expect(v, 'string')
  }

  const entry = (key, expr, inSlot) => {
    if (expr.forwarded) return expr.forwarded
    const name = attrName(key)
    const prefix = `Name: ${quote(name)}` + (key === name ? '' : `, Original: ${quote(key)}`)
    if (name === 'class') return `{${prefix}, Value: ${classes(expr)}}`
    if (name === 'style') {
      const css = style(expr)
      // Vue uses its VNode branch inside a dynamic native element. There
      // v-show contributes no style attribute at all when visible.
      if (inSlot && css.startsWith('ssr.Show(')) return `out.SlotShow(${css})`
      return `{${prefix}, Style: ${css}}`
    }

    if (expr.type === 'NullLiteral') return `{${prefix}, Omit: true}`
    if (isBooleanAttr(name)) {
      if (expr.type === 'StringLiteral') return `{${prefix}}`
      return `{${prefix}, Omit: !(${forms(value, imports).flag(expr)})}`
    }

    const v = value(expr)
    if (isLiteral(v.type)) return `{${prefix}, Omit: true}`
    if (isHiddenFlag(name, v.type)) {
      const omit = optionalScalar(v.type) ? `!ssr.OptionalTruthy(${v.code})` : `!ssr.Truthy(${v.code})`
      return `{${prefix}, Omit: ${omit}}`
    }
    if (optionalScalar(v.type)) {
      const attr = `ssr.OptionalAttr(${quote(name)}, ${v.code})`
      return key === name ? attr : `${attr}.WithName(${quote(key)})`
    }

    return `{${prefix}, Value: ${display(v, imports)}}`
  }

  const local = (pairs, inSlot = false) => {
    const fields = pairs.filter(
      ([key]) => !['key', 'ref', 'ref_for', 'ref_key'].includes(key) && !/^on[^a-z]/.test(key),
    )
    if (!fields.length) return 'nil'
    if (!fields.some(([, expr]) => expr.optionalKey)) {
      return literal(
        'ssr.Attrs',
        fields.map(([key, expr]) => entry(key, expr, inSlot)),
      )
    }

    // Missing spread keys must leave earlier attributes intact.
    const lines = fields.map(([key, expr]) => {
      const { optionalKey } = expr
      const attr = entry(key, expr, inSlot)
      const add = `result = append(result, ${attr.startsWith('{') ? 'ssr.Attribute' : ''}${attr})`
      return optionalKey ? `if ${optionalKey} != nil { ${add} }` : add
    })
    return `func() ssr.Attrs { result := make(ssr.Attrs, 0, ${fields.length})\n${lines.join('\n')}\nreturn result }()`
  }

  return { classes, styleText, local }
}
