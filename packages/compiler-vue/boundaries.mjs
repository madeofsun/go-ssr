import { isBuiltin } from 'node:module'
import { posix as path } from 'node:path'
import { babelParse, parse } from 'vue/compiler-sfc'
import { clientOnly, projectClientOnly } from './client-only.mjs'
export { clientOnly }

export const formatModule = '@vue-go/runtime/format'
export const dataModule = '@vue-go/runtime/data'
export const vuetifyModule = 'vuetify/components'

const clean = id => id.replaceAll('\\', '/').split(/[?#]/)[0]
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

function checkEdge(filename, target, location, resolved = false) {
  const from = side(filename)
  const to = side(target)
  const fail = reason => { throw new Error(`${filename}:${location}: ${reason}`) }
  if (to !== 'shared' && to !== from) {
    fail(`${from} code cannot import ${to}-only module ${target}`)
  }
  if (!resolved && nativeSource(filename) && !['vue', formatModule, dataModule, clientOnly, vuetifyModule].includes(target)) {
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
  const native = nativeSource(filename)
  if (native || requiredExtension) {
    const kind = side(filename)
    if (kind !== 'shared') throw new Error(`${filename}:1:1: Cannot compile a ${kind}-only module as shared Go`)
    if (requiredExtension && !filename.endsWith('.go.' + requiredExtension)) {
      throw new Error(`${filename}:1:1: Native compilation requires a *.go.${requiredExtension} file`)
    }
  }
  const blocks = []
  let projection = { source, imports: new Set() }
  if (filename.endsWith('.vue')) {
    const { descriptor, errors } = parse(source, { filename })
    if (errors.length) throw errors[0]
    // Vue removes event handlers from SSR output. Check their original expressions too.
    if (native && descriptor.template?.ast) visitTemplate(descriptor.template.ast)
    for (const block of [descriptor.script, descriptor.scriptSetup]) {
      if (!block) continue
      if (block.src) checkEdge(filename, block.src, block.loc.start.line + ':1')
      const { line, column, offset } = block.loc.start
      blocks.push({ code: block.content, startLine: line, startColumn: column - 1, startIndex: offset,
        lang: block.lang, template: native && block === descriptor.scriptSetup ? descriptor.template : null })
    }
  } else blocks.push({ code: source })

  function visitTemplate(node) {
    for (const prop of node.props ?? []) {
      for (const exp of [prop.arg, prop.exp, ...Object.values(prop.forParseResult ?? {})]) {
        if (exp?.ast) visit(exp.ast, exp.loc.start)
      }
    }
    if (node.content?.ast) visit(node.content.ast, node.content.loc.start)
    for (const child of node.children ?? []) visitTemplate(child)
  }

  function visit(node, templateLocation) {
    if (!node?.type || projection.imports.has(node)) return
    const location = () => templateLocation
      ? `${templateLocation.line}:${templateLocation.column}`
      : `${node.loc.start.line}:${node.loc.start.column + 1}`
    if (native && (node.type === 'ClassDeclaration' || node.type === 'ClassExpression')) {
      throw new Error(`${filename}:${location()}: Classes are forbidden in shared Go code. Use an interface and separate functions.`)
    }
    if (native && node.type === 'NewExpression') {
      throw new Error(`${filename}:${location()}: Constructor calls are unsupported in shared Go code. Use a record literal or a paired helper.`)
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
        throw new Error(`${filename}:${location()}: Use explicit imports instead of import.meta.glob`)
      }
    }
    if (specifier?.type === 'StringLiteral') {
      checkEdge(filename, specifier.value, location())
    } else if (native && specifier) {
      throw new Error(`${filename}:${location()}: Expected a literal module path`)
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) visit(item, templateLocation)
      } else if (child?.type) visit(child, templateLocation)
    }
  }
  for (const { code, lang, template, ...position } of blocks) {
    const plugins = ['typescript']
    if (lang === 'tsx' || lang === 'jsx') plugins.push('jsx')
    const { program } = babelParse(code, { sourceType: 'module', plugins, ...position })
    if (template) projection = projectClientOnly(filename, source, program, template)
    visit(program)
  }
  return projection
}

// Enforce the resolved graph too. This covers extensionless paths, aliases,
// dynamic chunks, and raw imports even if a transform creates the edge.
export function vueGoBoundaries() {
  let root, target
  const clientImports = new Map()
  const originals = new Map()
  function local(id) {
    if (!id || !path.isAbsolute(id) || id.includes('/node_modules/')) return
    // Linked workspace packages can be outside the Vite app root.
    return path.relative(root, clean(id))
  }
  function checkTarget(id) {
    const file = local(id)
    if (file && side(file) !== 'shared' && side(file) !== target) {
      throw new Error(`${file}:1:1: ${side(file)}-only code reached the ${target} build`)
    }
  }
  return {
    name: 'vue-go-boundaries',
    enforce: 'pre',
    // Vue hashes the source for scoped CSS. Use the same input on both builds.
    api: {
      componentIdGenerator(file, source, production, hash) {
        return hash(file + (production ? originals.get(file) ?? source : ''))
      },
    },
    buildStart() {
      clientImports.clear()
      originals.clear()
    },
    configResolved(config) {
      root = clean(config.root)
      target = config.build.ssr ? 'server' : 'client'
    },
    transform(code, id) {
      const file = local(id)
      if (!file || id.includes('?') || !/\.(?:vue|[cm]?[jt]s)$/.test(file)) return
      checkTarget(id)
      const { source, imports } = checkSource(file, code)
      if (target === 'client') {
        clientImports.set(file, new Set([...imports].map(node => node.source.value)))
      } else if (source !== code) {
        originals.set(file, code)
        return { code: source, map: null }
      }
    },
    async resolveId(source, importer, options) {
      const file = local(importer)
      if (!file || source.startsWith('\0') || !/\.(?:vue|[cm]?[jt]s)$/.test(file)) return
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      const dep = local(resolved?.id)
      const widget = dep && side(dep) === 'client' && clientImports.get(file)?.has(source)
      if (dep && !widget) checkEdge(file, dep, '1:1', true)
      return resolved
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk') Object.keys(chunk.modules).forEach(checkTarget)
      }
    },
  }
}
