import { NodeTypes } from '@vue/compiler-dom'
import { camelize, capitalize } from '@vue/shared'
import { walkIdentifiers } from 'vue/compiler-sfc'

export const clientOnly = '@vue-go/runtime/ClientOnly.vue'

// Both server compilers consume the same SFC projection. The browser keeps
// the original template, including Vue's normal prop and event type checks.
export function projectClientOnly(filename, source, program, template) {
  const imports = new Set()
  const widgets = new Map()
  const erase = []
  let wrapper = false
  function fail(node, message) {
    const { line, column } = node.loc.start
    const col = typeof node.type === 'string' ? column + 1 : column
    throw new Error(`${filename}:${line}:${col}: ${message}`)
  }

  for (const node of program.body) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type') continue
    const path = node.source.value
    const [spec] = node.specifiers
    const single = node.specifiers.length === 1 && spec.type === 'ImportDefaultSpecifier'
    if (path === clientOnly) {
      if (!single || spec.local.name !== 'ClientOnly') fail(node, 'Import the runtime default as ClientOnly')
      wrapper = true
    } else if (single && /^\.{1,2}\/.*\.client\.vue$/.test(path)) {
      widgets.set(spec.local.name, node)
    }
  }
  if (!wrapper) return { source, imports }

  const used = new Set()
  function reject(node, name) {
    if (widgets.has(name)) fail(node, `${name} may only appear as a component inside the ClientOnly default slot`)
  }
  for (const stmt of program.body) {
    if (stmt.type !== 'ImportDeclaration') walkIdentifiers(stmt, id => reject(id, id.name))
  }
  function expression(exp) {
    if (!exp || exp.isStatic) return
    if (exp.ast) walkIdentifiers(exp.ast, id => reject(exp, id.name))
    else reject(exp, exp.content)
  }
  function inspect(node, browser = false) {
    if (node.type === NodeTypes.INTERPOLATION && !browser) expression(node.content)
    if (node.type !== NodeTypes.ELEMENT) return
    const name = capitalize(camelize(node.tag))
    if (widgets.has(name)) {
      if (!browser) reject(node, name)
      used.add(name)
    }
    if (!browser) {
      for (const prop of node.props) {
        expression(prop.exp)
        expression(prop.arg)
      }
    }
    if (name !== 'ClientOnly' || browser) {
      for (const child of node.children) inspect(child, browser)
      return
    }
    if (node.tag !== 'ClientOnly') fail(node, 'Use the local <ClientOnly> tag')
    for (const prop of node.props) {
      if (prop.type !== NodeTypes.DIRECTIVE || !['if', 'else', 'else-if', 'for'].includes(prop.name)) {
        fail(prop, 'ClientOnly takes slots only. Pass props to the client component')
      }
    }
    let fallback = false
    for (const child of node.children) {
      const slot = child.tag === 'template' && child.props.find(p => p.type === NodeTypes.DIRECTIVE && p.name === 'slot')
      if (slot && (!slot.arg?.isStatic || !['default', 'fallback'].includes(slot.arg.content) || slot.exp)) {
        fail(slot, 'Expected #default or #fallback without slot props')
      }
      if (slot && slot.arg.content === 'fallback') {
        if (fallback) fail(slot, 'Duplicate ClientOnly fallback')
        fallback = true
        inspect(child)
      } else {
        inspect(child, true)
        erase.push([child.loc.start.offset, child.loc.end.offset])
      }
    }
  }
  for (const node of template?.ast?.children ?? []) inspect(node)
  for (const [name, node] of widgets) {
    if (!used.has(name)) fail(node, `Unused client component ${name}. Use it inside ClientOnly`)
    imports.add(node)
    erase.push([node.start, node.end])
  }

  // Preserve all offsets, including UTF-16 columns, for compiler diagnostics.
  let start = 0
  let projected = ''
  for (const [from, to] of erase.sort((a, b) => a[0] - b[0])) {
    projected += source.slice(start, from) + source.slice(from, to).replace(/[^\r\n]/g, ' ')
    start = to
  }
  return { source: projected + source.slice(start), imports }
}
