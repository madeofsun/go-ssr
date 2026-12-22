import { NodeTypes } from '@vue/compiler-dom'
import { camelize, capitalize } from '@vue/shared'
import { failure } from './diagnostics.mjs'

export const clientOnly = '@vue-go/runtime/ClientOnly.go.vue'

export const plainVue = file => file.endsWith('.vue') && !file.endsWith('.go.vue')
export const widgetImport = source => plainVue(source) && /^\.{1,2}\//.test(source) && !/[?#]/.test(source)

export function misplacedWidget(node, name) {
  return failure(node, name + ' may only be used as a component inside the ClientOnly default slot.',
    'Use a default import and render it inside <ClientOnly>. Shared components and fallbacks must use a *.go.vue file.')
}

// Only the runtime wrapper has special semantics. A local component named
// ClientOnly must never be able to hide its slot expressions from SSR checks.
export function clientOnlyContent(program, template) {
  const content = new Set()
  const wrapper = program.body.find(node => node.type === 'ImportDeclaration' &&
    node.importKind !== 'type' && node.source.value === clientOnly)
  if (!wrapper) return content
  const [spec] = wrapper.specifiers
  if (wrapper.specifiers.length !== 1 || spec.type !== 'ImportDefaultSpecifier' || spec.local.name !== 'ClientOnly') {
    throw failure(wrapper, 'Import the runtime default as ClientOnly')
  }

  function inspect(node) {
    if (node.type !== NodeTypes.ELEMENT) return
    if (capitalize(camelize(node.tag)) !== 'ClientOnly') {
      node.children.forEach(inspect)
      return
    }
    if (node.tag !== 'ClientOnly') throw failure(node, 'Use the local <ClientOnly> tag')
    for (const prop of node.props) {
      if (prop.type !== NodeTypes.DIRECTIVE || !['if', 'else', 'else-if', 'for'].includes(prop.name)) {
        throw failure(prop, 'ClientOnly takes slots only. Pass props to the client component')
      }
    }
    let fallback = false
    for (const child of node.children) {
      const slot = child.tag === 'template' && child.props.find(p => p.type === NodeTypes.DIRECTIVE && p.name === 'slot')
      if (slot && (!slot.arg?.isStatic || !['default', 'fallback'].includes(slot.arg.content) || slot.exp)) {
        throw failure(slot, 'Expected #default or #fallback without slot props')
      }
      if (slot && slot.arg.content === 'fallback') {
        if (fallback) throw failure(slot, 'Duplicate ClientOnly fallback')
        fallback = true
        inspect(child)
      } else content.add(child)
    }
  }
  template.ast?.children.forEach(inspect)
  return content
}
