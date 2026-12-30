import { check } from '@go-ssr/compiler/core'
import { createHead } from 'unhead/server'
import { isMetaArrayDupeKey, MetaTagsArrayable, resolveMetaKeyValue, resolveTags, unpackMeta } from 'unhead/utils'
import { properties } from './attributes.js'

const objectFields = (node, read) => {
  const fields = Object.create(null)
  for (const [key, value] of properties(node)) {
    const valid = typeof key === 'string' && key !== '__proto__' && !Object.hasOwn(fields, key)
    check(valid, 'Invalid or duplicate SEO field ' + key, node)
    fields[key] = read(value)
  }
  return fields
}

// Packed directives such as robots depend on the actual values, including false.
// Only fold literal fields. Never run application expressions in the compiler.
const packedContent = (key: string, node) => {
  const literals = objectFields(node, value => {
    if (value.type === 'UnaryExpression' && value.operator === '-' && value.argument.type === 'NumericLiteral') {
      return -value.argument.value
    }
    const literal = ['BooleanLiteral', 'StringLiteral', 'NumericLiteral'].includes(value.type)
    check(literal, 'Use literal fields in a packed ' + key + ' object', value)
    return value.value
  })
  const [tag] = unpackMeta({ [key]: literals })
  check(typeof tag?.content === 'string', 'Unsupported SEO object ' + key, node)
  return JSON.stringify(tag.content)
}

type Binding = {
  emit: () => string
  scalar: boolean
}

const metaEntry = (props, resolve: (id: string) => Binding, node) => {
  if (props.charset !== undefined) return `{Charset: ssr.Some(${resolve(props.charset).emit()})}`

  const name = props.name ?? props.property ?? props['http-equiv']
  check(typeof name === 'string', 'Unsupported SEO key', node)
  let attribute = 'Name'
  if (props.property !== undefined) {
    attribute = 'Property'
  } else if (props['http-equiv'] !== undefined) {
    attribute = 'HTTPEquiv'
  }

  const content = resolve(props.content)
  const fields = [attribute + ': ' + JSON.stringify(name), 'Content: ' + content.emit()]
  if (content.scalar) fields.push('ScalarSEO: true')
  if (props.media !== undefined) fields.push(`Media: ssr.Some(${resolve(props.media).emit()})`)
  if (isMetaArrayDupeKey('meta:' + name)) fields.push('Repeatable: true')
  return '{' + fields.join(', ') + '}'
}

export const seoMeta = (values: Map<string, any>, text, input) => {
  // Unhead can expand, deduplicate and order tags using only their shape.
  // Compile the surviving fields back to Go without reading request data.
  const bindings = new Map<string, Binding>()
  const bind = (emit: () => string, scalar = false) => {
    const id = String(bindings.size)
    bindings.set(id, { emit, scalar })
    return id
  }
  const resolve = (id: string) => {
    const binding = bindings.get(id)
    check(binding, 'Unsupported SEO metadata shape', input)
    return binding
  }

  const field = node => bind(() => text(node))
  const item = (node, key: string) => {
    check(node && node.type !== 'SpreadElement', 'Use explicit SEO entries', input)
    if (node.type !== 'ObjectExpression') return field(node)
    if (MetaTagsArrayable.has(resolveMetaKeyValue(key))) return objectFields(node, field)
    return bind(() => packedContent(key, node))
  }
  const shape = Object.create(null)
  for (const [key, value] of values) {
    if (value.type === 'ArrayExpression') {
      shape[key] = value.elements.map(element => item(element, key))
    } else if (value.type === 'ObjectExpression') {
      shape[key] = item(value, key)
    } else {
      shape[key] = bind(() => text(value), true)
    }
  }

  const head = createHead({ disableDefaults: true })
  head.push({ meta: unpackMeta(shape) })
  const entries = resolveTags(head).map(tag => metaEntry(tag.props, resolve, input))
  return `Meta: []ssr.Meta{${entries.join(', ')}}`
}
