import { check, expect, expression } from '@go-ssr/compiler/core'
import { properties } from './attributes.js'

export const headModule = '@unhead/vue'

const fields = (node, allowed: string[]) => {
  const values = new Map<string, any>()
  for (const [key, value] of properties(node)) {
    check(allowed.includes(key) && !values.has(key), 'Invalid or duplicate head field ' + key, node)
    values.set(key, value)
  }
  return values
}

export const setupHead = (call, env, api) => {
  check(call.arguments.length === 1 && !call.typeParameters, 'Use useHead({ title, meta, link })', call)
  const unwrap = node => (node?.type === 'ArrowFunctionExpression' && !node.params.length ? node.body : node)
  const input = unwrap(call.arguments[0])
  const text = node => {
    const ref = node.type === 'Identifier' && env.scope.get(node.name)?.ref
    if (ref) {
      ref.used = true
      return expect(ref, 'string')
    }
    const value = expect(expression(unwrap(node), env.scope, env.models, env.imports, false, 'string'), 'string')
    // Getters observe settled query refs. Plain fields capture the setup value.
    if (input !== call.arguments[0] || unwrap(node) !== node || !env.prefetch.length || node.type === 'StringLiteral')
      return value
    const name = 'headValue' + env.locals.length
    env.locals.push({ statement: name + ' := ' + value })
    return name
  }
  const result: string[] = []
  if (api === 'useSeoMeta') {
    const entries: string[] = []
    for (const [key, value] of properties(input)) {
      if (key === 'title') {
        result.push(`Title: ssr.Some(${text(value)})`)
        continue
      }
      const og = key.startsWith('og')
      const name = key.replace(
        /([A-Z])/g,
        letter => (og || key.startsWith('twitter') ? ':' : '-') + letter.toLowerCase(),
      )
      for (const item of value.type === 'ArrayExpression' ? value.elements : [value]) {
        entries.push(`{${og ? 'Property' : 'Name'}: ${JSON.stringify(name)}, Content: ${text(item)}}`)
      }
    }
    result.push(`Meta: []ssr.Meta{${entries.join(', ')}}`)
    env.head.push(`out.UseHead(ssr.Head{${result.join(', ')}})`)
    return
  }
  const head = fields(input, ['title', 'titleTemplate', 'meta', 'link', 'htmlAttrs', 'bodyAttrs'])
  if (head.has('title')) result.push(`Title: ssr.Some(${text(head.get('title'))})`)
  if (head.has('titleTemplate')) result.push(`TitleTemplate: ssr.Some(${text(head.get('titleTemplate'))})`)
  for (const key of ['htmlAttrs', 'bodyAttrs']) {
    if (!head.has(key)) continue
    const attrs = properties(head.get(key)).map(([name, value]) => {
      check(
        /^(?:lang|dir|class|id|data-[\w-]+|aria-[\w-]+)$/.test(name),
        'Unsupported document attribute ' + name,
        value,
      )
      return JSON.stringify(name) + ': ' + text(value)
    })
    result.push((key === 'htmlAttrs' ? 'HTMLAttrs' : 'BodyAttrs') + ': map[string]string{' + attrs.join(', ') + '}')
  }
  for (const kind of ['meta', 'link']) {
    const list = head.get(kind)
    if (!list) continue
    check(list.type === 'ArrayExpression', 'Use an array of head entries', list)
    const type = kind === 'meta' ? 'Meta' : 'Link'
    const entries = list.elements.map(entry => {
      check(entry?.type === 'ObjectExpression', 'Use explicit head entries', list)
      if (kind === 'meta') {
        const meta = fields(entry, ['name', 'property', 'content'])
        check(meta.size === 2 && meta.has('content'), 'Use a meta name or property and content', entry)
        const key = meta.has('name') ? 'Name' : 'Property'
        return `{${key}: ${text(meta.get(key.toLowerCase()))}, Content: ${text(meta.get('content'))}}`
      }
      check(api !== 'useHeadSafe', 'Use useHead for links in shared components', entry)
      const link = fields(entry, ['rel', 'href'])
      check(link.size === 2, 'Use a link rel and href', entry)
      return `{Rel: ${text(link.get('rel'))}, Href: ${text(link.get('href'))}}`
    })
    result.push(`${type}: []ssr.${type}{${entries.join(', ')}}`)
  }
  env.head.push(`out.UseHead(ssr.Head{${result.join(', ')}})`)
}
