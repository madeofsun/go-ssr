import { check, expression } from '@go-ssr/compiler/core'
import { useHeadSafe } from 'unhead'
import { capoTagWeight, createHead } from 'unhead/server'
import { dedupeKey, isMetaArrayDupeKey, normalizeEntryToTags, resolveTags } from 'unhead/utils'
import { properties } from './attributes.js'

const quote = JSON.stringify

// Serialize in source order. JSON-LD commonly has literal keys such as
// @context that cannot be fields of a native TypeScript record.
const jsonContent = (node, env, safe: boolean): string => {
  if (node.type === 'ObjectExpression') {
    const parts: string[] = []
    for (const [key, value] of properties(node)) {
      if (safe && ['__proto__', 'constructor', 'prototype'].includes(key)) continue
      parts.push(quote(quote(key) + ':') + ' + ' + jsonContent(value, env, safe))
    }
    return ['"{"', ...parts.flatMap((part, i) => (i ? ['","', part] : [part])), '"}"'].join(' + ')
  }
  if (node.type === 'ArrayExpression') {
    const parts = node.elements.map(element => jsonContent(element, env, safe))
    return ['"["', ...parts.flatMap((part, i) => (i ? ['","', part] : [part])), '"]"'].join(' + ')
  }
  if (node.type === 'NullLiteral') return '"null"'
  const value = expression(node, env.scope, env.models, env.imports)
  return `ssr.HeadJSON(${value.code})`
}

const attributeName = /^[a-zA-Z][\w:.-]*$/

// Normalize one entry at a time. Unhead can determine the allowed attributes
// and priority before the compiler knows the request's actual values.
export const headTag = (kind: string, node, text, env, safe: boolean) => {
  const values = node.type === 'ObjectExpression' ? properties(node) : [['innerHTML', node]]
  const input = Object.create(null)
  const bindings = new Map<string, () => string>()
  const document = kind === 'htmlAttrs' || kind === 'bodyAttrs'
  for (const [key, value] of values) {
    check(attributeName.test(key) && !Object.hasOwn(input, key), 'Invalid or duplicate head attribute ' + key, value)
    if (key === 'tagPriority') {
      if (value.type === 'UnaryExpression' && value.operator === '-' && value.argument.type === 'NumericLiteral') {
        input[key] = -value.argument.value
      } else {
        check(['StringLiteral', 'NumericLiteral'].includes(value.type), 'Use a literal tagPriority', value)
        input[key] = value.value
      }
      continue
    }
    check(
      !['tagPosition', 'tagDuplicateStrategy', 'processTemplateParams'].includes(key),
      'Unsupported head option ' + key,
      value,
    )
    if (value.type === 'BooleanLiteral' || value.type === 'NullLiteral') {
      if (value.value || key.startsWith('data-')) input[key] = value.value
      continue
    }
    if (!safe) check(!/^on/i.test(key), 'Use a browser handler for head events', value)
    if (
      ['type', 'rel', 'name', 'property', 'http-equiv', 'key', 'charset', 'innerHTML', 'textContent'].includes(key) &&
      value.type === 'StringLiteral'
    ) {
      input[key] = value.value
      continue
    }
    const content = key === 'innerHTML' || key === 'textContent'
    const source = value.type === 'ArrowFunctionExpression' ? value.body : value
    const json = content && (source.type === 'ObjectExpression' || source.type === 'ArrayExpression')
    if (json && !values.some(([name]) => name === 'type')) input.type = 'application/json'
    const marker = content && safe ? '"value"' : 'value'
    input[key] = key === 'style' ? 'color:' + marker : marker
    bindings.set(key.toLowerCase(), () => (json ? jsonContent(source, env, safe) : text(value, true)))
  }

  let tag
  if (safe) {
    const head = createHead({ disableDefaults: true })
    useHeadSafe(head, { [kind]: document || kind === 'base' ? input : [input] })
    ;[tag] = resolveTags(head)
  } else {
    ;[tag] = normalizeEntryToTags({ [kind]: input }, [])
  }
  if (!tag) return
  const read = (name, value) => bindings.get(name.toLowerCase())?.() ?? quote(String(value))
  const attrs: string[] = []
  for (const [name, raw] of Object.entries(tag.props)) {
    if (raw === false || raw === null) continue
    const code = read(name === 'data-hid' && tag.key ? 'key' : name, raw)
    attrs.push(document ? quote(name) + ': ' + code : `{Name:${quote(name)}, Value:${code}}`)
  }
  if (document) return `${kind === 'htmlAttrs' ? 'HTMLAttrs' : 'BodyAttrs'}: map[string]string{${attrs.join(',')}}`
  const parts = [`Kind:${quote(kind)}`, `Weight:${capoTagWeight(tag)}`, `Attrs:[]ssr.HeadAttr{${attrs.join(',')}}`]
  if (tag.key) parts.push('Key:' + read('key', tag.key))
  if (safe) parts.push('Safe:true')
  const content = tag.textContent ?? tag.innerHTML
  if (content !== undefined)
    parts.push('Content:' + read(tag.textContent !== undefined ? 'textContent' : 'innerHTML', content))
  if (kind === 'meta' && isMetaArrayDupeKey(dedupeKey(tag) ?? '')) parts.push('Repeatable:true')
  return '{' + parts.join(',') + '}'
}
