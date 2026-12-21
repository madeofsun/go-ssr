import { isBuiltin } from 'node:module'
import { posix as path } from 'node:path'
import { babelParse, parse } from 'vue/compiler-sfc'
import { clientOnly, projectClientOnly } from './client-only.mjs'
import { diagnose, failure } from './diagnostics.mjs'
import { checkSharedOperation, watchInitializers } from './safety.mjs'
export { clientOnly }

export const formatModule = '@vue-go/runtime/format'
export const asyncModule = '@vue-go/runtime/async'
export const dataModule = '@vue-go/runtime/data'
export const vuetifyModule = 'vuetify/components'

export const clean = id => id.replaceAll('\\', '/').split(/[?#]/)[0]
const serverAPI = id => isBuiltin(id) || id.startsWith('node:') ||
  ['vue/server-renderer', '@vue/server-renderer', '@vue-go/compiler-vue'].includes(id)

export function side(filename) {
  const name = clean(filename)
  if (serverAPI(name)) return 'server'
  const parts = name.split('/')
  const file = parts.pop()
  const matches = ['client', 'server'].filter(kind =>
    parts.includes(kind) || file.split('.').includes(kind) || file.startsWith('entry-' + kind + '.'))
  if (matches.length > 1) throw new Error(`${filename}:1:1: Conflicting client and server boundaries`)
  return matches[0] ?? 'shared'
}

const nativeSource = filename => /\.go\.(ts|vue)$/.test(clean(filename))

export function checkEdge(filename, target, location, resolved = false) {
  const from = side(filename)
  const to = side(target)
  const fail = reason => {
    if (typeof location === 'string') throw new Error(`${filename}:${location}: ${reason}`)
    throw failure(location, reason, 'Keep platform dependencies in the matching client or server entry point.')
  }
  if (to !== 'shared' && to !== from) {
    fail(`${from} code cannot import ${to}-only module ${target}`)
  }
  if (!resolved && nativeSource(filename) && !['vue', formatModule, dataModule, asyncModule, clientOnly, vuetifyModule].includes(target)) {
    if (!target.startsWith('.')) {
      fail(`Unsupported import: shared dependency ${target} needs a paired Go implementation`)
    }
    if (!/\.go(?:\.ts|\.vue)?$/.test(target)) {
      fail(`Unsupported import: ${target} must use a *.go.ts or *.go.vue source`)
    }
  }
}

// Inspect original TS before Vite can erase type imports or tree-shake an edge.
// Walk nested functions as well as top-level imports and re-exports.
export function checkSource(filename, source, requiredExtension) {
  return diagnose(filename, source, () => inspectSource(filename, source, requiredExtension))
}

function inspectSource(filename, source, requiredExtension) {
  const native = nativeSource(filename)
  if (native || requiredExtension) {
    const kind = side(filename)
    if (kind !== 'shared') throw new Error(`Cannot compile a ${kind}-only module as shared Go`)
    if (requiredExtension && !filename.endsWith('.go.' + requiredExtension)) {
      throw new Error(`Native compilation requires a *.go.${requiredExtension} file`)
    }
  }
  const blocks = []
  let initializers = new Set()
  let projection = { source, imports: new Set() }
  if (filename.endsWith('.vue')) {
    const { descriptor, errors } = parse(source, { filename })
    if (errors.length) throw errors[0]
    // Vue removes event handlers from SSR output. Check their original expressions too.
    if (native && descriptor.template?.ast) visitTemplate(descriptor.template.ast)
    for (const block of [descriptor.script, descriptor.scriptSetup]) {
      if (!block) continue
      if (block.src) checkEdge(filename, block.src, block)
      const { line, column, offset } = block.loc.start
      blocks.push({ code: block.content, startLine: line, startColumn: column - 1, startIndex: offset,
        lang: block.lang, setup: native && block === descriptor.scriptSetup, template: descriptor.template })
    }
  } else blocks.push({ code: source })

  function visitTemplate(node, browser = false) {
    for (const prop of node.props ?? []) {
      for (const exp of [prop.arg, prop.exp, ...Object.values(prop.forParseResult ?? {})]) {
        if (exp?.ast) visit(exp.ast, exp, browser || (prop.name === 'on' && exp === prop.exp))
      }
    }
    if (node.content?.ast) visit(node.content.ast, node.content, browser)
    for (const child of node.children ?? []) {
      const fallback = child.props?.some(p => p.name === 'slot' && p.arg?.content === 'fallback')
      visitTemplate(child, browser || (node.tag === 'ClientOnly' && !fallback))
    }
  }

  function visit(node, templateExpression, browser = false) {
    if (!node?.type || projection.imports.has(node)) return
    const location = templateExpression ?? node
    if (native && !browser) checkSharedOperation(node, location, initializers)
    if (native && (node.type === 'ClassDeclaration' || node.type === 'ClassExpression')) {
      throw failure(location, 'Classes are forbidden in shared Go code. Use an interface and separate functions.')
    }
    if (native && node.type === 'NewExpression') {
      throw failure(location, 'Constructor calls are unsupported in shared Go code. Use a record literal or a paired helper.')
    }
    let specifier
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type)) {
      specifier = node.source
    } else if (node.type === 'ImportExpression') specifier = node.source
    else if (node.type === 'TSImportType') specifier = node.argument
    else if (node.type === 'TSExternalModuleReference') specifier = node.expression
    else if (node.type === 'CallExpression') {
      const fn = node.callee
      if (fn.type === 'Import' || fn.name === 'require') specifier = node.arguments[0]
      if (native && fn.object?.type === 'MetaProperty' && fn.property?.name?.startsWith('glob')) {
        throw failure(location, 'Use explicit imports instead of import.meta.glob')
      }
    }
    if (specifier?.type === 'StringLiteral') {
      checkEdge(filename, specifier.value, location)
    } else if (native && specifier) {
      throw failure(location, 'Expected a literal module path')
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) visit(item, templateExpression, browser)
      } else if (child?.type) visit(child, templateExpression, browser)
    }
  }
  for (const { code, lang, setup, template, ...position } of blocks) {
    const plugins = ['typescript']
    if (lang === 'tsx' || lang === 'jsx') plugins.push('jsx')
    const { program } = babelParse(code, { sourceType: 'module', plugins, ...position })
    if (setup) {
      if (template) projection = projectClientOnly(source, program, template)
      initializers = watchInitializers(program)
    }
    visit(program)
  }
  return projection
}
