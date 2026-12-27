import { check, expect, expression } from '@go-ssr/compiler/core'
import { properties } from './attributes.js'

export const headModule = '@go-ssr/runtime/head'

const fields = (node, allowed: string[]) => {
  const values = new Map<string, any>()
  for (const [key, value] of properties(node)) {
    check(allowed.includes(key) && !values.has(key), 'Invalid or duplicate head field ' + key, node)
    values.set(key, value)
  }
  return values
}

export const setupHead = (call, env) => {
  check(call.arguments.length === 1 && !call.typeParameters, 'Use useHead({ title, meta, link })', call)
  const head = fields(call.arguments[0], ['title', 'meta', 'link'])
  const text = node => expect(expression(node, env.scope, env.models, env.imports, false, 'string'), 'string')
  const result: string[] = []
  if (head.has('title')) result.push(`Title: ssr.Some(${text(head.get('title'))})`)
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
      const link = fields(entry, ['rel', 'href'])
      check(link.size === 2, 'Use a link rel and href', entry)
      return `{Rel: ${text(link.get('rel'))}, Href: ${text(link.get('href'))}}`
    })
    result.push(`${type}: []ssr.${type}{${entries.join(', ')}}`)
  }
  env.locals.push({ statement: `out.UseHead(ssr.Head{${result.join(', ')}})` })
}
