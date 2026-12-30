import { headTag } from './head-tags.js'
import { check, display, expect, expression, functionResult } from '@go-ssr/compiler/core'
import { properties } from './attributes.js'
import { seoMeta } from './seo-meta.js'

export const headModule = '@unhead/vue'

const fields = (node, allowed?: string[]) => {
  const values = new Map<string, any>()
  for (const [key, value] of properties(node)) {
    const valid = typeof key === 'string' && key !== '__proto__' && (!allowed || allowed.includes(key))
    check(valid && !values.has(key), 'Invalid or duplicate head field ' + key, node)
    values.set(key, value)
  }
  return values
}

export const setupHead = (call, env, api) => {
  check(call.arguments.length === 1 && !call.typeParameters, 'Use useHead({ title, meta, link })', call)
  const unwrap = node => (node?.type === 'ArrowFunctionExpression' && !node.params.length ? node.body : node)
  const input = unwrap(call.arguments[0])
  const text = (node, allowNumber = false) => {
    const ref = node.type === 'Identifier' && env.scope.get(node.name)?.ref
    if (ref) ref.used = true
    const source =
      ref || expression(unwrap(node), env.scope, env.models, env.imports, false, allowNumber ? undefined : 'string')
    const numeric = allowNumber && (source.type === 'int' || source.type === 'float64')
    const value = numeric ? display(source, env.imports) : expect(source, 'string')
    // transformSetup wraps a useHead object in a getter on the Vue side.
    const reactive = api === 'useHead' || ref || input !== call.arguments[0] || unwrap(node) !== node
    if (reactive || !env.prefetch.length || node.type === 'StringLiteral') return value

    const name = 'headValue' + env.locals.length
    env.locals.push({ statement: name + ' := ' + value })
    return name
  }

  const result: string[] = []
  const seo = api === 'useSeoMeta'
  const head = fields(
    input,
    seo
      ? undefined
      : ['title', 'titleTemplate', 'meta', 'link', 'htmlAttrs', 'bodyAttrs', 'style', 'script', 'noscript', 'base'],
  )
  if (head.has('title')) result.push(`Title: ssr.Some(${text(head.get('title'))})`)
  const template = head.get('titleTemplate')
  if (template?.type === 'ArrowFunctionExpression' || template?.type === 'FunctionExpression') {
    const [arg, extra] = template.params
    check(!extra && (!arg || arg.type === 'Identifier'), 'Use a single title parameter', template)
    const scope = new Map(env.scope)
    if (arg) scope.set(arg.name, { type: 'string|undefined', code: 'pageTitle' })
    const value = functionResult(template, env, scope, 'string')
    result.push(`FormatTitle: func(pageTitle *string) string { return ${expect(value, 'string')} }`)
  } else if (template) {
    result.push(`TitleTemplate: ssr.Some(${text(template)})`)
  }
  if (seo) {
    head.delete('title')
    head.delete('titleTemplate')
    result.push(seoMeta(head, node => text(node, true), input))
    env.head.push(`out.UseHead(ssr.Head{${result.join(', ')}})`)
    return
  }

  const tags: string[] = []
  for (const [kind, value] of head) {
    if (kind === 'title' || kind === 'titleTemplate') continue
    const single = ['htmlAttrs', 'bodyAttrs', 'base'].includes(kind)
    check(single || value.type === 'ArrayExpression', 'Use an array of head entries', value)
    for (const node of single ? [value] : value.elements) {
      check(node && node.type !== 'SpreadElement', 'Use explicit head entries', value)
      const tag = headTag(kind, node, text, env, api === 'useHeadSafe')
      if (!tag) continue
      if (kind.endsWith('Attrs')) result.push(tag)
      else tags.push(tag)
    }
  }
  if (tags.length) result.push(`Tags: []ssr.HeadTag{${tags.join(', ')}}`)
  env.head.push(`out.UseHead(ssr.Head{${result.join(', ')}})`)
}
