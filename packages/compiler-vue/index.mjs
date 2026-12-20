import { execFileSync } from 'node:child_process'
import { babelParse, compileTemplate, parse } from 'vue/compiler-sfc'
import { NodeTypes } from '@vue/compiler-dom'
import { isBooleanAttr, propsToAttrMap } from '@vue/shared'
import { prepareScripts } from './setup.mjs'
import { display, expect, expression, field } from './expressions.mjs'

const quote = JSON.stringify
const identifier = (node, name) => node?.type === 'Identifier' && node.name === name
const calls = (node, name) => node?.type === 'CallExpression' && identifier(node.callee, name)

function properties(object) {
  if (object.type !== 'ObjectExpression') throw new Error('Expected explicit props')
  return object.properties.map(prop => {
    if (prop.type !== 'ObjectProperty' || prop.computed) throw new Error('Unsupported dynamic prop')
    return [prop.key.name ?? prop.key.value, prop.value]
  })
}

// Check directives before Vue drops browser-only operations such as :key.
function checkTemplate(node) {
  for (const prop of node.props ?? []) {
    if (prop.type !== NodeTypes.DIRECTIVE) continue
    const { line, column } = prop.loc.start
    const fail = message => { throw new Error(`${line}:${column}: ${message}`) }
    if (!['if', 'else-if', 'else', 'for', 'bind', 'on'].includes(prop.name)) {
      fail(`Unsupported directive v-${prop.name}`)
    }
    if (prop.name === 'bind') {
      if (!prop.arg?.isStatic || prop.modifiers.length) fail('Expected a static attribute name')
      if (prop.arg.content === 'key' && !/^[a-zA-Z]\w*(\.\w+)*$/.test(prop.exp?.content ?? '')) {
        fail('Expected a simple :key field path')
      }
    }
  }
  for (const child of node.children ?? []) checkTemplate(child)
}

// Use Vue's own SSR transforms for whitespace, static escaping, comments and
// fragment placement. Parse the compiler output as data. Never execute it.
function ssrBody(source, filename) {
  const { descriptor, errors } = parse(source, { filename })
  if (errors.length) throw errors[0]
  const { template, styles } = descriptor
  if (!template || template.src || template.lang) throw new Error('Expected an inline HTML template')
  if (styles.some(style => style.scoped) || descriptor.cssVars.length) {
    throw new Error('Scoped styles and CSS variables are unsupported')
  }
  checkTemplate(template.ast)
  const result = compileTemplate({
    filename, source: template.content, id: filename,
    ssr: true, isProd: true, ssrCssVars: [], compilerOptions: { comments: false },
  })
  if (result.errors.length) throw result.errors[0]
  const { program } = babelParse(result.code, { sourceType: 'module' })
  const body = program.body.filter(node => node.type !== 'ImportDeclaration')
  if (body.length !== 1 || !identifier(body[0].declaration?.id, 'ssrRender')) {
    throw new Error('Unsupported Vue SSR module shape')
  }
  return body[0].declaration.body.body
}

function component(name, spec, components, models, imports) {
  const lines = []
  const { setup } = spec
  if (setup) {
    const input = setup.props ? ', props ' + setup.props : ''
    lines.push(`func render${name}(out *ssr.Buffer${input}) {`)
  } else {
    lines.push(`type ${name}Bindings struct {`)
    for (const [key, type] of Object.entries(spec.bindings)) {
      if (!models.has(type) && !['string', 'int', 'bool'].includes(type) &&
          !(type.startsWith('[]') && models.has('*' + type.slice(2)))) {
        throw new Error(`Unknown binding type ${type}`)
      }
      lines.push(`${field(key)} ${type}`)
    }
    lines.push('}', `func render${name}(out *ssr.Buffer, ctx ${name}Bindings) {`)
  }
  const children = new Map()
  let loop = 0
  let pending = ''
  function emit(line) {
    if (pending) lines.push(`out.WriteString(${quote(pending)})`)
    pending = ''
    lines.push(line)
  }

  function attr(key, value, merged) {
    if (!/^[a-z][a-z0-9-]*$/.test(key) || /^on/.test(key) || ['style', 'innerhtml'].includes(key)) {
      throw new Error(`Unsupported attribute ${key}`)
    }
    if (isBooleanAttr(key)) {
      emit(`out.BoolAttr(${quote(key)}, ${expect(value, 'bool')})`)
    } else if (key === 'class') {
      emit(`out.Attr("class", ssr.ClassString(${expect(value, 'string')}))`)
    } else {
      const method = merged ? 'MergedAttr' : 'Attr'
      if (value.type === 'optionalString') {
        emit(`if value := ${value.code}; value.Present && value.Value != nil {`)
        emit(`out.${method}(${quote(key)}, *value.Value)`)
        emit('}')
      } else {
        emit(`out.${method}(${quote(key)}, ${display(value, imports)})`)
      }
    }
  }

  function binding(node, scope) {
    const value = n => expression(n, scope, models, imports)
    if (node.type === 'ConditionalExpression' && calls(node.test, '_ssrIncludeBooleanAttr')) {
      const key = node.consequent.value?.slice(1)
      if (!isBooleanAttr(key) || node.alternate.value !== '') throw new Error('Invalid boolean attribute')
      return attr(key, value(node.test.arguments[0]), false)
    }
    const [arg, second] = node.arguments ?? []
    if (calls(node, '_ssrInterpolate')) return emit(`out.Text(${display(value(arg), imports)})`)
    if (calls(node, '_ssrRenderClass')) {
      return emit(`out.Text(ssr.ClassString(${expect(value(arg), 'string')}))`)
    }
    if (calls(node, '_ssrRenderAttr') && arg.type === 'StringLiteral') {
      return attr(arg.value, value(second), false)
    }
    if (calls(node, '_ssrRenderAttrs') && !second) {
      // Components accept exactly their declared props. No extra attributes
      // can fall through from a parent, so _attrs is always empty.
      if (identifier(arg, '_attrs')) return
      if (calls(arg, '_mergeProps') && arg.arguments.length === 2 && identifier(arg.arguments[1], '_attrs')) {
        for (const [key, expr] of properties(arg.arguments[0])) {
          if (['ref', 'ref_for', 'ref_key', 'key'].includes(key)) continue
          const name = Object.hasOwn(propsToAttrMap, key) ? propsToAttrMap[key] : key.toLowerCase()
          // A static boolean attribute is present even with an empty value.
          if (isBooleanAttr(name) && expr.type === 'StringLiteral') pending += ' ' + name
          else attr(name, value(expr), true)
        }
        return
      }
    }
    throw new Error(`Unsupported SSR binding: ${node.callee?.name ?? node.type}`)
  }

  function child(node, scope) {
    const [ref, props, slots, parent] = node.arguments
    const target = children.get(ref.name)
    if (!target || slots?.type !== 'NullLiteral' || !identifier(parent, '_parent') || node.arguments.length !== 4) {
      throw new Error('Expected a static component without slots')
    }
    const required = new Map(Object.entries(components[target].bindings))
    const args = []
    let input = props
    if (calls(props, '_mergeProps') && props.arguments.length === 2 && identifier(props.arguments[1], '_attrs')) {
      input = props.arguments[0]
    }
    const empty = input.type === 'NullLiteral' || identifier(input, '_attrs')
    for (const [key, expr] of empty ? [] : properties(input)) {
      if (key === 'key') continue
      const value = expression(expr, scope, models, imports)
      if (!required.has(key)) throw new Error(`Unexpected prop ${target}.${key}`)
      args.push(`${field(key)}: ${expect(value, required.get(key))}`)
      required.delete(key)
    }
    if (required.size) throw new Error(`Missing props for ${target}: ${[...required.keys()].join(', ')}`)
    const childSetup = components[target].setup
    if (childSetup && !childSetup.props) return emit(`render${target}(out)`)
    const type = childSetup ? '&' + childSetup.props.slice(1) : target + 'Bindings'
    emit(`render${target}(out, ${type}{${args.join(', ')}})`)
  }

  function statements(nodes, scope) {
    for (const node of nodes) {
      if (node.type === 'VariableDeclaration' && node.declarations.length === 1) {
        const { id, init } = node.declarations[0]
        if (!calls(init, '_resolveComponent')) throw new Error('Unsupported SSR declaration')
        const target = init.arguments[0].value
        if (!Object.hasOwn(components, target) || (setup && !setup.children.has(target))) throw new Error(`Unknown component ${target}`)
        children.set(id.name, target)
      } else if (node.type === 'IfStatement') {
        emit(`if ${expect(expression(node.test, scope, models, imports), 'bool')} {`)
        statements(node.consequent.body, scope)
        if (node.alternate) {
          emit('} else {')
          statements(node.alternate.body ?? [node.alternate], scope)
        }
        emit('}')
      } else if (calls(node.expression, '_ssrRenderList')) {
        const [source, callback] = node.expression.arguments
        const list = expression(source, scope, models, imports)
        if (!list.type.startsWith('[]') || callback.type !== 'ArrowFunctionExpression' ||
            callback.params.length !== 1 || callback.params[0].type !== 'Identifier') {
          throw new Error('v-for requires one item binding and an array of records')
        }
        const index = 'i' + loop++
        const inner = new Map(scope)
        const item = { type: '*' + list.type.slice(2), code: `&${list.code}[${index}]` }
        inner.set(callback.params[0].name, item)
        emit(`for ${index} := range ${list.code} {`)
        const header = lines.length - 1
        statements(callback.body.body, inner)
        emit('}')
        if (!item.used) lines[header] = `for range ${list.code} {`
      } else if (calls(node.expression, '_push')) {
        const [arg] = node.expression.arguments
        if (calls(arg, '_ssrRenderComponent')) {
          child(arg, scope)
        } else if (arg.type === 'TemplateLiteral') {
          for (const [i, part] of arg.quasis.entries()) {
            if (part.value.cooked == null) throw new Error('Invalid template literal')
            pending += part.value.cooked
            if (arg.expressions[i]) binding(arg.expressions[i], scope)
          }
        } else throw new Error('Unsupported raw HTML output')
      } else throw new Error(`Unsupported SSR statement: ${node.expression?.callee?.name ?? node.type}`)
    }
  }

  const ctx = setup ? { members: setup.members } : { type: name + 'Bindings', code: 'ctx' }
  const scope = new Map([['_ctx', ctx]])
  statements(ssrBody(spec.source, spec.filename), scope)
  emit('}')
  if (setup) {
    const locals = setup.locals.map(({ binding, rhs }) =>
      binding.used ? `${binding.code} := ${rhs}` : `_ = ${rhs}`)
    lines.splice(1, 0, ...locals)
  }
  return lines.join('\n')
}

export function compile({ packageName, records = {}, components, modules = {} }) {
  const imports = new Set()
  const models = new Map(Object.entries(records).map(([name, fields]) => ['*' + name, fields]))
  const { declarations, prepared } = prepareScripts(components, modules, models, imports)
  for (const [name, spec] of Object.entries(prepared)) {
    if (!spec.setup) models.set(name + 'Bindings', spec.bindings)
  }
  const functions = Object.entries(prepared).map(([name, spec]) => {
    try {
      return component(name, spec, prepared, models, imports)
    } catch (error) {
      throw new Error(`${spec.filename}: ${error.message}`, { cause: error })
    }
  }).join('\n\n')
  const input = `// Code generated by @vue-go/compiler-vue. DO NOT EDIT.
package ${packageName}

import (
${[...imports].map(name => quote(name)).join('\n')}
"vue-go-ssr/go/ssr"
)

${declarations.join('\n\n')}

${functions}
`
  return execFileSync('gofmt', { input, encoding: 'utf8' })
}
