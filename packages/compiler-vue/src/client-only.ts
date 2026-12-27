import { failure } from '@go-ssr/compiler/core'
import { NodeTypes } from '@vue/compiler-dom'
import { camelize, capitalize } from '@vue/shared'

export const clientOnly = '@go-ssr/runtime/ClientOnly.go.vue'

// A single const owns the callback and its dependencies. The server can
// discard that declaration without evaluating any part of the argument.
export const clientMacro = decl => {
  if (decl?.type !== 'VariableDeclaration' || decl.declarations.length !== 1) return
  const { id, init } = decl.declarations[0]
  if (init?.type !== 'CallExpression' || init.callee.type !== 'Identifier' || init.callee.name !== '$clientOnly') return
  const [fn] = init.arguments
  if (
    decl.kind !== 'const' ||
    id.type !== 'Identifier' ||
    init.arguments.length !== 1 ||
    !['ArrowFunctionExpression', 'FunctionExpression'].includes(fn.type)
  ) {
    throw invalidClientMacro(init)
  }

  return init
}

export const invalidClientMacro = node => {
  return failure(
    node,
    '$clientOnly requires one inline function in a separate const declaration.',
    'Use const handle = $clientOnly(() => { ... }) in *.go.ts, <script setup> in *.go.vue or a Pinia Setup Store.',
  )
}

export const checkBinding = id => {
  if (id?.name?.endsWith('$')) {
    throw failure(
      id,
      'The trailing $ marker has been removed.',
      'Use a plain variable name or wrap a browser function with const handle = $clientOnly(() => { ... }).',
    )
  }
}

export const plainVue = file => file.endsWith('.vue') && !file.endsWith('.go.vue')
export const widgetImport = source => plainVue(source) && /^\.{1,2}\//.test(source) && !/[?#]/.test(source)

export const misplacedWidget = (node, name) => {
  return failure(
    node,
    name + ' may only be used as a component inside the ClientOnly default slot.',
    'Use a default import and render it inside <ClientOnly>. Shared components and fallbacks must use a *.go.vue file.',
  )
}

// Only the runtime wrapper has special semantics. A local component named
// ClientOnly must never be able to hide its slot expressions from SSR checks.
export const clientOnlyContent = (program, template) => {
  const content = new Set()
  const wrapper = program.body.find(
    node => node.type === 'ImportDeclaration' && node.importKind !== 'type' && node.source.value === clientOnly,
  )
  if (!wrapper) return content
  const [spec] = wrapper.specifiers
  if (wrapper.specifiers.length !== 1 || spec.type !== 'ImportDefaultSpecifier' || spec.local.name !== 'ClientOnly') {
    throw failure(wrapper, 'Import the runtime default as ClientOnly')
  }

  const inspect = node => {
    if (node.type !== NodeTypes.ELEMENT) return
    if (capitalize(camelize(node.tag)) !== 'ClientOnly') {
      node.children.forEach(inspect)
      return
    }
    if (node.tag !== 'ClientOnly') throw failure(node, 'Use the local <ClientOnly> tag')
    for (const prop of node.props) {
      if (prop.type === NodeTypes.ATTRIBUTE && prop.name === 'when' && prop.value?.content === 'visible') continue
      if (prop.type !== NodeTypes.DIRECTIVE || !['if', 'else', 'else-if', 'for'].includes(prop.name)) {
        throw failure(prop, 'ClientOnly takes slots and an optional when="visible". Pass widget props to the component')
      }
    }

    const named = new Set()
    for (const child of node.children) {
      const slot =
        child.tag === 'template' && child.props.find(p => p.type === NodeTypes.DIRECTIVE && p.name === 'slot')
      if (slot && (!slot.arg?.isStatic || !['default', 'fallback', 'error'].includes(slot.arg.content) || slot.exp)) {
        throw failure(slot, 'Expected #default, #fallback or #error without slot props')
      }

      const name = slot?.arg?.content
      if (name && name !== 'default') {
        if (named.has(name)) throw failure(slot, 'Duplicate ClientOnly ' + name)
        named.add(name)
        inspect(child)
      } else {
        content.add(child)
      }
    }
  }

  template.ast?.children.forEach(inspect)
  return content
}
