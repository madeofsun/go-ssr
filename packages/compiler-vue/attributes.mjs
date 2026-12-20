import { isBooleanAttr, propsToAttrMap } from '@vue/shared'
import { display, expect, expression } from './expressions.mjs'
import { forms } from './forms.mjs'
import { isLiteral, optionalScalar } from './types.mjs'

const quote = JSON.stringify

function literal(type, fields) {
  return fields.length < 2 ? `${type}{${fields.join('')}}` : `${type}{\n${fields.join(',\n')},\n}`
}

export function properties(object) {
  if (object.type !== 'ObjectExpression') throw new Error('Expected explicit props')
  return object.properties.map(prop => {
    if (prop.type !== 'ObjectProperty' || prop.computed) throw new Error('Unsupported dynamic prop')
    return [prop.key.name ?? prop.key.value, prop.value]
  })
}

function bindingEntries(node) {
  // Enumerate array-index keys first, in JS order, at compile time.
  const entries = Object.create(null)
  for (const [key, expr] of properties(node)) {
    if (key === '__proto__' || Object.hasOwn(entries, key)) {
      throw new Error(`Unsupported or duplicate class/style key ${key}`)
    }
    entries[key] = expr
  }
  return Object.entries(entries)
}

export function attrName(key) {
  const name = Object.hasOwn(propsToAttrMap, key) ? propsToAttrMap[key] : key.toLowerCase()
  if (!/^[a-z][a-z0-9-]*$/.test(name) || /^on/.test(name) || ['innerhtml', 'textcontent'].includes(name)) {
    throw new Error(`Unsupported attribute ${key}`)
  }
  return name
}

// Class/style values stay unescaped until the final HTML write.
export function attributes(scope, models, imports) {
  const value = node => expression(node, scope, models, imports)
  const flag = node => expect(value(node), 'bool')

  function classes(node) {
    if (node.type === 'ArrayExpression') {
      return `ssr.Classes(${node.elements.map(classes).join(', ')})`
    }
    if (node.type === 'ObjectExpression') {
      const parts = bindingEntries(node).map(([key, expr]) => `ssr.ClassIf(${quote(key)}, ${flag(expr)})`)
      return `ssr.Classes(${parts.join(', ')})`
    }
    if (node.type === 'LogicalExpression' && node.operator === '&&') {
      return `ssr.ClassIf(${classes(node.right)}, ${flag(node.left)})`
    }
    if (node.type === 'NullLiteral' || node.type === 'BooleanLiteral') return '""'
    return `ssr.ClassString(${expect(value(node), 'string')})`
  }

  function style(node) {
    if (node.type === 'ConditionalExpression' && node.consequent.type === 'NullLiteral' &&
        node.alternate.type === 'ObjectExpression') {
      const entries = properties(node.alternate)
      if (entries.length === 1 && entries[0][0] === 'display' && entries[0][1].value === 'none') {
        return `ssr.Show(${flag(node.test)})`
      }
    }
    if (node.type === 'ArrayExpression') {
      return `ssr.MergeStyle(${node.elements.map(style).join(', ')})`
    }
    if (node.type === 'ObjectExpression') {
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
    return `ssr.ParseStyle(${expect(value(node), 'string')})`
  }

  function styleText(node) {
    // Vue writes a single string unchanged on a non-merged element.
    if (node.type === 'NullLiteral') return '""'
    if (node.type === 'ArrayExpression' || node.type === 'ObjectExpression' ||
        (node.type === 'ConditionalExpression' && node.consequent.type === 'NullLiteral')) return style(node) + '.String()'
    return expect(value(node), 'string')
  }

  function entry(key, expr) {
    const name = attrName(key)
    const prefix = `Name: ${quote(name)}`
    if (name === 'class') return `{${prefix}, Value: ${classes(expr)}}`
    if (name === 'style') return `{${prefix}, Style: ${style(expr)}}`
    if (expr.type === 'NullLiteral') return `{${prefix}, Omit: true}`
    if (isBooleanAttr(name)) {
      if (expr.type === 'StringLiteral') return `{${prefix}}`
      return `{${prefix}, Omit: !(${forms(value, imports).flag(expr)})}`
    }
    const v = value(expr)
    if (isLiteral(v.type)) return `{${prefix}, Omit: true}`
    if (optionalScalar(v.type)) return `ssr.OptionalAttr(${quote(name)}, ${v.code})`
    return `{${prefix}, Value: ${display(v, imports)}}`
  }

  function local(pairs) {
    const entries = pairs
      .filter(([key]) => !['key', 'ref', 'ref_for', 'ref_key'].includes(key) && !/^on[^a-z]/.test(key))
      .map(([key, expr]) => entry(key, expr))
    if (!entries.length) return 'nil'
    return literal('ssr.Attrs', entries)
  }

  return { classes, styleText, local }
}
