import { assetImport } from './template.js'
import { headModule } from './head.js'
import {
  asyncModule,
  errorModule,
  checkSharedOperation,
  normalizePatternInitializers,
  dataModule,
  diagnose,
  failure,
  formatModule,
  type IntegrationRegistry,
} from '@go-ssr/compiler/core'
import { isBuiltin } from 'node:module'
import { posix as path } from 'node:path'
import { babelParse, parse } from 'vue/compiler-sfc'
import {
  clientOnly,
  clientOnlyContent,
  invalidClientMacro,
  plainVue,
  widgetImport,
  misplacedWidget,
} from './client-only.js'
import { checkPiniaImport, inspectStore, registerStore } from './pinia.js'
import { readRoutes } from './router.js'
import { suspenseQueryModule } from './colada.js'
import { projectBrowser } from './browser.js'
import { setupEffects } from './safety.js'

export { clientOnly }

export const errorBoundary = '@go-ssr/runtime/ErrorBoundary.go.vue'
export const routerModule = '@go-ssr/runtime/router'
export const nativeModules = [
  'vue',
  'pinia',
  '@pinia/colada',
  suspenseQueryModule,
  'vue-router',
  'vue-router/experimental',
  'vue-router/experimental/pinia-colada',
  formatModule,
  dataModule,
  asyncModule,
  routerModule,
  headModule,
  errorModule,
  clientOnly,
  errorBoundary,
  '@go-ssr/runtime/setup',
  '@go-ssr/platform-vue',
]

export const clean = id => id.replaceAll('\\', '/').split(/[?#]/)[0]
const serverAPI = id =>
  isBuiltin(id) ||
  id.startsWith('node:') ||
  [
    'vue/server-renderer',
    '@vue/server-renderer',
    '@go-ssr/compiler',
    '@go-ssr/compiler/core',
    '@go-ssr/compiler-vue',
    '@go-ssr/compiler-vue/routing',
  ].includes(id)

export const side = filename => {
  const name = clean(filename)
  // Unhead's client entry is safe to import from universal app factories.
  if (name === '@unhead/vue/client' || name.endsWith('/@unhead/vue/dist/client.mjs')) return 'shared'
  if (serverAPI(name)) return 'server'
  const parts = name.split('/')
  const file = parts.pop()
  const matches = ['client', 'server'].filter(
    kind => parts.includes(kind) || file.split('.').includes(kind) || file.startsWith('entry-' + kind + '.'),
  )
  if (matches.length > 1) throw new Error(`${filename}:1:1: Conflicting client and server boundaries`)
  return matches[0] ?? (plainVue(name) ? 'client' : 'shared')
}

const nativeSource = filename => /\.go\.(ts|vue)$/.test(clean(filename))

const emitHint = 'Declare const emit = defineEmits<Events>() in <script setup> and call emit(...) in handlers.'
const callsDefineEmits = node => node?.type === 'CallExpression' && node.callee.name === 'defineEmits'

// Only this top-level declaration may own the macro, including in plain
// ClientOnly components. Check original source before erasing browser code.
const emitsDeclaration = (program, native) => {
  for (const stmt of program.body) {
    if (stmt.type !== 'VariableDeclaration') continue
    for (const { id, init } of stmt.declarations) {
      if (!callsDefineEmits(init)) continue
      if (stmt.kind !== 'const' || stmt.declarations.length !== 1 || id.name !== 'emit') {
        throw failure(stmt, 'defineEmits requires a separate const emit binding.', emitHint)
      }
      if (native && (init.arguments.length || init.typeParameters?.params.length !== 1)) {
        throw failure(init, 'Shared components require a type-only declaration for defineEmits.', emitHint)
      }
      return stmt
    }
  }
}

type EdgeOptions = {
  resolved?: boolean
  browser?: boolean
  widget?: boolean
  integrations?: Pick<IntegrationRegistry, 'has'>
}

export const checkEdge = (
  filename,
  target,
  location,
  { resolved, browser, widget, integrations }: EdgeOptions = {},
) => {
  const name = clean(target)
  if ((resolved || target.startsWith('.') || path.isAbsolute(target)) && plainVue(name)) {
    // Plain components can compose further Vue children. The first edge
    // into that tree must be a validated ClientOnly import in a shared SFC.
    if (/\.(client|server)\.vue$/.test(name)) {
      throw failure(location, 'Side-specific Vue filenames are unsupported. Use a plain *.vue file inside ClientOnly.')
    }
    if (!widget && !plainVue(filename)) throw misplacedWidget(location, target)
  }

  const from = browser ? 'client' : side(filename)
  const to = side(target)
  const fail = reason => {
    if (typeof location === 'string') throw new Error(`${filename}:${location}: ${reason}`)
    throw failure(location, reason, 'Keep platform dependencies in the matching client or server entry point.')
  }
  if (to !== 'shared' && to !== from) {
    fail(`${from} code cannot import ${to}-only module ${target}`)
  }

  if (
    !browser &&
    !resolved &&
    nativeSource(filename) &&
    !nativeModules.includes(target) &&
    !(filename.endsWith('.vue') && assetImport(target)) &&
    !integrations?.has(target)
  ) {
    if (!target.startsWith('.')) {
      fail(`Unsupported import: shared dependency ${target} needs a paired Go implementation`)
    }

    if (!/\.go(?:\.ts|\.vue)?$/.test(target)) {
      fail(`Unsupported import: ${target} must use a *.go.ts or *.go.vue source`)
    }
  }
}

// Browser exports have ordinary names. Check both ends of a named import
// regardless of which module Vite visits first or how the import is aliased.
type BoundaryRead = {
  file: string
  source: string
  spec: { local: { name: string } }
  path: string[]
}

export const boundaryGraph = () => {
  const clients = new Map<string, string>()
  const reads = new Map<string, Map<string, BoundaryRead>>()
  const storeIDs = new Map<string, string>()

  const invalidate = (file: string) => {
    for (const [key, owner] of clients) {
      if (owner === file) clients.delete(key)
    }
    for (const [key, importers] of reads) {
      importers.delete(file)
      if (!importers.size) reads.delete(key)
    }
    for (const [id, owner] of storeIDs) {
      if (owner === file) storeIDs.delete(id)
    }
  }

  const verify = (key: string) => {
    const read = reads.get(key)?.values().next().value
    if (!read || !clients.has(key)) return
    diagnose(read.file, read.source, () => {
      throw failure(
        read.spec,
        `Browser-only binding ${read.spec.local.name} is reachable during SSR via ${read.path.join(' → ')}.`,
        'Use this import in $clientOnly(() => { ... }), a browser event or a lifecycle hook.',
      )
    })
  }

  return {
    storeIDs,
    invalidate,
    inspect(file, source, program, { browser, paths }) {
      for (const stmt of program.body) {
        if (stmt.type === 'ExportNamedDeclaration' && browser.has(stmt)) {
          const decl = stmt.declaration
          const id = decl.id ?? decl.declarations[0].id
          const key = path.normalize(file) + ':' + id.name
          clients.set(key, file)
          verify(key)
        }
        if (
          stmt.type !== 'ImportDeclaration' ||
          stmt.importKind === 'type' ||
          !stmt.source.value.startsWith('.') ||
          !/\.go(?:\.ts)?$/.test(stmt.source.value)
        ) {
          continue
        }

        const base = path.join(path.dirname(file), stmt.source.value)
        for (const spec of stmt.specifiers) {
          const via = paths.get(spec.local.name)
          if (!via || spec.type !== 'ImportSpecifier' || spec.importKind === 'type') continue
          const key = (base.endsWith('.ts') ? base : base + '.ts') + ':' + spec.imported.name
          const importers = reads.get(key) ?? new Map<string, BoundaryRead>()
          importers.set(file, { file, source, spec, path: via })
          reads.set(key, importers)
          verify(key)
        }
      }
    },
  }
}

// Inspect original TS before Vite can erase type imports or tree-shake an edge.
// Walk nested functions as well as top-level imports and re-exports.
export const checkSource = (
  filename: string,
  source: string,
  requiredExtension?: string,
  graph?: ReturnType<typeof boundaryGraph>,
  integrations?: Pick<IntegrationRegistry, 'has'>,
  importer = filename,
) => {
  // A new SFC may have lost its script entirely.
  graph?.invalidate(importer)
  return diagnose(importer, source, () =>
    inspectSource(filename, source, requiredExtension, graph, integrations, importer),
  )
}

const declarationName = stmt => {
  const declaration = stmt.type === 'ExportNamedDeclaration' ? stmt.declaration : stmt
  const id = declaration?.type === 'VariableDeclaration' ? declaration.declarations[0]?.id : declaration?.id
  return id?.type === 'Identifier' ? id.name : undefined
}

const inspectSource = (filename, source, requiredExtension, graph, integrations, importer) => {
  const native = nativeSource(filename)
  const vue = filename.endsWith('.vue')

  if (native || requiredExtension) {
    const kind = side(filename)
    if (!plainVue(filename) && kind !== 'shared') throw new Error(`Cannot compile a ${kind}-only module as shared Go`)
    if (requiredExtension && !filename.endsWith('.go.' + requiredExtension)) {
      throw new Error(`Native compilation requires a *.go.${requiredExtension} file`)
    }
  }

  const blocks: {
    code: string
    startLine?: number
    startColumn?: number
    startIndex?: number
    lang?: string
    scriptSetup?: boolean
    template?: import('vue/compiler-sfc').SFCTemplateBlock | null
  }[] = []
  let initializers = new Set()
  const clientImports = new Set()
  let projection: Partial<ReturnType<typeof projectBrowser>> & { source: string } = { source }
  let clientContent = new Set()
  let emits
  let emitUse
  let store
  let routes

  const checkEmitter = (name, location) => {
    if (name === '$emit') throw failure(location, '$emit is forbidden.', emitHint)
    if (name === 'emit') emitUse ??= location
  }

  const visitExpression = (exp, browser) => {
    if (!exp || exp.isStatic) return
    if (exp.ast) {
      visit(exp.ast, exp, browser)
    } else if (exp.ast === null) {
      // Vue skips the Babel AST for simple identifiers like @click="$emit".
      if (exp.content.trim() === '$clientOnly') throw invalidClientMacro(exp)
      checkEmitter(exp.content.trim(), exp)
    }
  }

  const visitTemplate = (node, browser = false) => {
    for (const prop of node.props ?? []) {
      const key = prop.name === 'bind' && prop.arg?.isStatic ? prop.arg.content : prop.name
      if (native && /^classname$/i.test(key)) {
        throw failure(prop, 'className is forbidden in shared templates.', 'Use class or :class.')
      }
      for (const exp of [prop.arg, prop.exp, ...Object.values(prop.forParseResult ?? {})]) {
        visitExpression(exp, browser || (prop.name === 'on' && exp === prop.exp))
      }
    }

    visitExpression(node.content, browser)
    for (const child of node.children ?? []) visitTemplate(child, browser || clientContent.has(child))
  }

  const visit = (node, templateExpression = null, browser = false) => {
    if (!node?.type) return
    const location = templateExpression ?? node
    if (node.type === 'Identifier' && node.name === '$clientOnly' && !projection.macros?.has(node)) {
      throw invalidClientMacro(location)
    }
    if (store?.actions.has(node)) browser = true

    if (vue) {
      if (node.type === 'Identifier' && node.name === '$emit') checkEmitter(node.name, location)
      if (node.callee?.name === 'emit') checkEmitter('emit', location)
      if (node.computed && (node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression')) {
        const key = node.property
        const name = key.type === 'TemplateLiteral' && !key.expressions.length ? key.quasis[0].value.cooked : key.value
        if (name === '$emit') checkEmitter(name, location)
      }
      if (callsDefineEmits(node) && node !== emits?.declarations[0].init) {
        throw failure(location, 'defineEmits requires a top-level const emit binding.', emitHint)
      }
    }

    if (native && !browser) checkSharedOperation(node, location, initializers)

    let specifier
    if (
      ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(node.type)
    ) {
      specifier = node.source
    } else if (node.type === 'TSImportType') {
      specifier = node.argument
    } else if (node.type === 'TSExternalModuleReference') {
      specifier = node.expression
    } else if (node.type === 'CallExpression') {
      const fn = node.callee
      if (fn.type === 'Import' || fn.name === 'require') specifier = node.arguments[0]
      if (native && fn.object?.type === 'MetaProperty' && fn.property?.name?.startsWith('glob')) {
        throw failure(location, 'Use explicit imports instead of import.meta.glob')
      }
    }
    if (specifier?.type === 'StringLiteral') {
      if (specifier.value === 'pinia') checkPiniaImport(filename, node, native && !browser)
      const widget =
        browser &&
        filename.endsWith('.go.vue') &&
        ((node.type === 'ImportDeclaration' && widgetImport(specifier.value)) ||
          projection.widgetSources?.has(specifier))
      checkEdge(filename, specifier.value, location, { browser, widget, integrations })
      if (browser) clientImports.add(specifier.value)
    } else if (native && specifier) {
      throw failure(location, 'Expected a literal module path')
    }

    for (const child of Object.values<{ type?: string }>(node)) {
      if (Array.isArray(child)) {
        for (const item of child) visit(item, templateExpression, browser)
      } else if (child?.type) {
        visit(child, templateExpression, browser)
      }
    }
  }

  if (vue) {
    const { descriptor, errors } = parse(source, { filename })
    if (errors.length) throw errors[0]
    if (native && descriptor.cssVars.length) {
      throw failure(
        descriptor.styles.find(style => style.content.includes('v-bind')),
        'SFC CSS v-bind() is forbidden.',
        'Bind a CSS custom property with :style and read it with var().',
      )
    }

    if (descriptor.template?.ast && (!native || !descriptor.scriptSetup)) {
      visitTemplate(descriptor.template.ast, !native)
    }

    for (const block of [descriptor.script, descriptor.scriptSetup]) {
      if (!block) continue
      if (block.src) checkEdge(filename, block.src, block, { integrations })
      const { line, column, offset } = block.loc.start
      blocks.push({
        code: block.content,
        startLine: line,
        startColumn: column - 1,
        startIndex: offset,
        lang: block.lang,
        scriptSetup: block === descriptor.scriptSetup,
        template: descriptor.template,
      })
    }
  } else {
    blocks.push({ code: source })
  }

  for (const { code, lang, scriptSetup, template, ...position } of blocks) {
    const plugins: ('typescript' | 'jsx')[] = ['typescript']
    if (lang === 'tsx' || lang === 'jsx') plugins.push('jsx')
    const { program } = babelParse(code, { sourceType: 'module', plugins, ...position })
    if (native) normalizePatternInitializers(program)
    const setup = native && scriptSetup
    if (scriptSetup) emits = emitsDeclaration(program, native)
    if (setup && template?.ast) {
      clientContent = clientOnlyContent(program, template)
      visitTemplate(template.ast)
    }

    if (filename.endsWith('.go.ts')) {
      routes = readRoutes(filename, program)
      if (!routes) store = inspectStore(filename, program)
    }
    if (setup || filename.endsWith('.go.ts')) {
      const projected = projectBrowser(source, program, template, {
        setup,
        emits,
        forGo: !!requiredExtension,
        clientContent,
        store,
      })
      projection = projected
      graph?.inspect(importer, source, program, projected)
      if (setup) initializers = setupEffects(program.body.filter(stmt => !projected.browser.has(stmt)))

      for (const stmt of program.body) {
        try {
          visit(stmt, null, projected.browser.has(stmt))
        } catch (error) {
          const path = projected.paths.get(declarationName(stmt))
          if (path?.length > 2 || path?.[0] === 'template') {
            if (!(error instanceof Error)) throw error
            const diagnostic = error as Error & { hint?: string }
            diagnostic.hint =
              'SSR path ' + path.join(' → ') + '. ' + (diagnostic.hint ?? 'Move the operation into a browser handler.')
          }
          throw error
        }
      }
    } else {
      visit(program)
    }
  }

  if (emitUse && !emits) throw failure(emitUse, 'emit requires a defineEmits declaration.', emitHint)
  if (store && graph) registerStore(graph.storeIDs, filename, store.id)
  return { source: projection.source, clientSource: projection.clientSource ?? source, clientImports, store, routes }
}
