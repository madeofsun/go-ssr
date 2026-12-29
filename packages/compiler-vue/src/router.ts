import { goPackages, failure } from '@go-ssr/compiler/core'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix as path, relative, sep } from 'node:path'
import { createRouterMatcher } from 'vue-router'
import { babelParse, parse } from 'vue/compiler-sfc'
import { properties } from './attributes.js'
import { requireDefaultSlot } from './slots.js'

export const routerPackage = goPackages.router

export type RouteImportMode = 'async' | 'sync'

export type ComponentSource = {
  filename: string
  outputFilename?: string
  source: string
  exported?: boolean
  bindings?: Record<string, string>
  macro?: Map<string, string>
  exportsLoaders?: boolean
}

export type PreparedComponent = ComponentSource & {
  original: string
  bindings: Record<string, string>
  globals?: Set<string>
  setup?: {
    children: Map<string, string>
    outlets?: Set<string | null>
    [key: string]: unknown
  }
}

type RouteParam = {
  name: string
  repeatable: boolean
  optional: boolean
}

type MetadataValue = string | boolean | number | null | Metadata | MetadataValue[]
type Metadata = { [name: string]: MetadataValue }

type Route = {
  meta?: Metadata
  layout?: string
  loader?: string
  loaders?: string[]
  name: string
  pattern: string
  file: string
  component: string
  props: boolean
  segments: string[]
}

type RankedRoute = Route & {
  ancestors: string[]
  keys: RouteParam[]
  index: boolean
  indexChildren: string[]
  parentKeys: number
  middleware?: string[]
}

export type Pages = {
  layouts: ReadonlyMap<string, string>
  modules: Record<string, string>
  hookSources?: ReadonlyMap<string, string>
  components: Record<string, ComponentSource>
  routes: RankedRoute[]
}

const quote = JSON.stringify

const fields = (node, allowed, label) => {
  if (node?.type !== 'ObjectExpression') throw failure(node, `Use an explicit object for ${label}`)
  const result = new Map()

  for (const [key, value] of properties(node)) {
    if (!allowed.includes(key) || result.has(key)) {
      throw failure(value, `Unsupported or duplicate ${label} field ${key}`)
    }
    result.set(key, value)
  }

  return result
}

// One declarative table is consumed by Vue Router and the Go generator.
export const readRoutes = (filename, program) => {
  const importsRouteRecord = program.body.some(
    node =>
      node.type === 'ImportDeclaration' &&
      node.source.value === 'vue-router' &&
      node.specifiers.some(spec => spec.imported?.name === 'RouteRecordRaw'),
  )
  if (!importsRouteRecord) return

  const pages = new Map()
  let table

  for (const node of program.body) {
    if (node.type === 'ImportDeclaration') {
      if (node.importKind === 'type') continue
      const [spec] = node.specifiers
      if (
        node.specifiers.length !== 1 ||
        spec.type !== 'ImportDefaultSpecifier' ||
        !/^\.\.?\//.test(node.source.value) ||
        !node.source.value.endsWith('.go.vue')
      ) {
        throw failure(node, 'Import route pages directly from *.go.vue files')
      }

      pages.set(spec.local.name, path.join(path.dirname(filename), node.source.value))
      continue
    }

    const decl = node.declaration
    if (
      node.type !== 'ExportNamedDeclaration' ||
      decl?.kind !== 'const' ||
      decl.declarations.length !== 1 ||
      decl.declarations[0].id.name !== 'routes' ||
      decl.declarations[0].init?.type !== 'ArrayExpression'
    ) {
      throw failure(node, 'Use export const routes with a static array of route records')
    }

    table = decl.declarations[0].init
  }
  if (!table?.elements.length) throw failure(program, 'Expected a non-empty exported routes array')
  const routes: Route[] = []

  const visit = (row, parent?: { pattern: string }) => {
    if (!row) throw failure(table, 'Missing route record')
    const record = fields(row, ['name', 'path', 'component', 'props', 'children'], 'route')
    const name = record.get('name')?.value
    const segment = record.get('path')?.value
    const component = record.get('component')?.name
    if (record.get('name')?.type !== 'StringLiteral' || record.get('path')?.type !== 'StringLiteral') {
      throw failure(row, 'Use literal strings for route name and path')
    }
    const props = record.get('props')
    if (!pages.has(component)) throw failure(row, 'Use an imported route component')
    if (props && props.type !== 'BooleanLiteral') throw failure(props, 'Route props must be true or false')
    if (parent && segment.startsWith('/')) throw failure(row, 'Use a relative path for a child route')
    const pattern = parent && segment ? parent.pattern.replace(/\/$/, '') + '/' + segment : (parent?.pattern ?? segment)
    addRoute(routes, { name, pattern, component, file: pages.get(component), props: !!props?.value }, row)
    const children = record.get('children')
    if (children && children.type !== 'ArrayExpression') throw failure(children, 'Use a static children array')
    return { name, path: segment, component: {}, children: children?.elements.map(child => visit(child, { pattern })) }
  }

  return rank(
    routes,
    table.elements.map(row => visit(row)),
  )
}

const addRoute = (routes: Route[], route: Omit<Route, 'segments'>, node?) => {
  const { name, pattern } = route
  if (typeof name !== 'string' || !name || routes.some(r => r.name === name)) {
    throw failure(node, 'Use a unique literal route name')
  }
  if (typeof pattern !== 'string' || !pattern.startsWith('/')) throw failure(node, 'Use an absolute literal route path')
  const segments = pattern === '/' ? [] : pattern.slice(1).split('/')
  const params = new Set()

  for (const part of segments) {
    if (/^[A-Za-z0-9_-]+$/.test(part)) continue
    const match = /^:([a-zA-Z][a-zA-Z0-9]*)(?:\(\.\*\))?[?+*]?$/.exec(part)
    if (!match || params.has(match[1])) {
      throw failure(
        node,
        'Use static segments or unique route parameters with optional, repeatable or catch-all modifiers',
      )
    }

    params.add(match[1])
  }

  routes.push({ ...route, segments })
}

// Ask the installed router for the exact order, keys and path expressions.
// The segment allowlist above keeps the emitted patterns in Go's RE2 subset.
const rank = (routes: Route[], tree): RankedRoute[] => {
  const matcher = createRouterMatcher(tree, { strict: true, sensitive: true })
  const byName = new Map(routes.map(r => [r.name, r]))
  const patterns = new Map()
  return matcher.getRoutes().map(m => {
    const route = byName.get(String(m.record.name))!
    const ancestors: string[] = []
    for (let p = m.parent; p; p = p.parent) {
      if (p.record.name) ancestors.unshift(String(p.record.name))
    }

    const pattern = m.re.source.replaceAll('\\/', '/')
    const previous = patterns.get(pattern)
    if (previous && !previous.ancestors.includes(route.name)) {
      throw new Error(`Ambiguous route paths in ${previous.file} and ${route.file} (${route.pattern})`)
    }

    const parent = m.parent
    const index = parent?.record.path === m.record.path
    // A componentless parent may share its URL with another group.
    const indexChildren: string[] = []
    if (index && !parent.record.name) {
      const descendants = [...parent.children]
      for (const child of descendants) {
        if (child.record.name && child.record.path !== parent.record.path) {
          indexChildren.push(String(child.record.name))
        }
        descendants.push(...child.children)
      }
    }

    const result = {
      ...route,
      ancestors,
      pattern,
      keys: m.keys,
      index: index && !!parent?.record.name,
      indexChildren,
      parentKeys: parent?.keys.length ?? 0,
    }
    patterns.set(pattern, result)
    return result
  })
}

// Keep output paths legal in Go and distinguish each Vue file convention.
export const pagePart = (part: string) => {
  const group = /^\(([a-zA-Z0-9][a-zA-Z0-9_-]*)\)$/.exec(part)
  if (group) return 'group_' + group[1]

  const match = /^(?:\[(\.\.\.)?([a-zA-Z][a-zA-Z0-9]*)\]|\[\[(\.\.\.)?([a-zA-Z][a-zA-Z0-9]*)\]\])(\+)?$/.exec(part)
  if (!match) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(part)) throw new Error(`Unsupported page segment ${part}`)
    return part
  }

  const [, rest, name, optionalRest, optional, many] = match
  return (
    (optional ? 'optional_' : '') +
    (many ? 'list_' : '') +
    (rest || optionalRest ? 'catchall_' : 'param_') +
    (name || optional)
  )
}

const metadataValue = (node): Metadata[string] => {
  switch (node?.type) {
    case 'NullLiteral':
      return null
    case 'BooleanLiteral':
    case 'StringLiteral':
      return node.value
    case 'NumericLiteral':
      if (Number.isFinite(node.value)) return node.value
      break
    case 'UnaryExpression':
      if (node.operator === '-' && node.argument.type === 'NumericLiteral' && Number.isFinite(node.argument.value)) {
        return -node.argument.value
      }
      break
    case 'ArrayExpression':
      return node.elements.map(metadataValue)
    case 'ObjectExpression':
      return pageMetadata(node)
  }
  throw failure(node, 'Use serializable literal page metadata')
}

const pageMetadata = (node, fields?: Map<string, unknown>): Metadata => {
  const values: Metadata = {}
  for (const [name, value] of properties(node)) {
    if (typeof name !== 'string' || name === '__proto__' || Object.hasOwn(values, name) || fields?.has(name)) {
      throw failure(value, `Invalid or duplicate page metadata key ${name}`)
    }
    if (fields && ['middleware', 'loader', 'loaders'].includes(name)) fields.set(name, value)
    else values[name] = metadataValue(value)
  }
  return values
}

// Vue Router extracts the macro from the original SFC for the JS build.
// Resolve direct imports without executing any application code.
const pageMacro = (filename, setup, hooks: ReadonlyMap<string, string>, blocks) => {
  if (!setup) return
  const { program } = babelParse(setup.content, { sourceType: 'module', plugins: ['typescript'] })
  const calls = program.body.flatMap(n =>
    n.type === 'ExpressionStatement' &&
    n.expression.type === 'CallExpression' &&
    n.expression.callee.type === 'Identifier' &&
    n.expression.callee.name === 'definePage'
      ? [n.expression]
      : [],
  )
  if (!calls.length) return
  const call = calls[0]
  if (blocks.length || calls.length !== 1 || call.arguments.length !== 1) {
    throw failure(call, 'Use a single definePage() declaration without a route block')
  }
  const config = fields(call.arguments[0], ['name', 'props', 'meta'], 'definePage')
  if (config.has('name') && (config.get('name').type !== 'StringLiteral' || !config.get('name').value)) {
    throw failure(call, 'Use a literal page name')
  }
  if (config.has('props') && config.get('props').type !== 'BooleanLiteral') {
    throw failure(call, 'Use boolean page props')
  }
  const imports = new Map()
  const special = new Map()
  const meta = config.has('meta') ? pageMetadata(config.get('meta'), special) : undefined
  if (meta?.key !== undefined && meta.key !== false && meta.key !== 'path' && meta.key !== 'fullPath') {
    throw failure(config.get('meta'), 'Use false, "path" or "fullPath" for a page key')
  }
  if (meta?.keepAlive !== undefined && typeof meta.keepAlive !== 'boolean') {
    throw failure(config.get('meta'), 'Use a boolean for page keepAlive')
  }

  const directImport = (id, directory: string, named = false) => {
    const decl =
      id?.type === 'Identifier' &&
      program.body.find(
        (n): n is Extract<typeof n, { type: 'ImportDeclaration' }> =>
          n.type === 'ImportDeclaration' &&
          n.importKind !== 'type' &&
          n.specifiers.some(
            spec =>
              spec.local.name === id.name &&
              (spec.type === 'ImportDefaultSpecifier' || (named && spec.type === 'ImportSpecifier')),
          ),
      )
    const file = decl && hooks.get(path.join(path.dirname(filename), decl.source.value.replace(/\.ts$/, '') + '.ts'))
    if (
      !file ||
      !decl.source.value.startsWith('.') ||
      !file.startsWith('src/' + directory + '/') ||
      file.endsWith('.global.go.ts')
    ) {
      throw failure(
        id,
        `Import ${directory === 'loaders' ? 'a navigation loader' : 'named middleware'} directly from src/${directory}/*.go.ts`,
      )
    }

    imports.set(id.name, file)
    const spec = decl.specifiers.find(spec => spec.local.name === id.name)
    if (spec?.type === 'ImportSpecifier' && spec.imported.type === 'Identifier') return file + '#' + spec.imported.name
    return file
  }
  const list = special.get('middleware')
  if (list) {
    if (list.type !== 'ArrayExpression') throw failure(list, 'Use a static middleware array')
    for (const id of list.elements) directImport(id ?? list, 'middleware')
  }

  const loader = special.has('loader') ? directImport(special.get('loader'), 'loaders') : undefined
  const array = special.get('loaders')
  if (array && (array.type !== 'ArrayExpression' || loader))
    throw failure(array, 'Use one loaders array in page metadata')
  const loaders = array ? [...new Set<string>(array.elements.map(id => directImport(id, 'loaders', true)))] : undefined
  return { imports, meta, loader, loaders }
}

export type RouteResources = {
  pages: ReadonlyMap<string, string>
  layouts: ReadonlyMap<string, string>
  middleware: ReadonlyMap<string, string>
}

const discover = (root: string, dir: string, extension: string, registered?: ReadonlyMap<string, string>) => {
  const files = new Map(registered)
  const folder = path.join(root, 'src', dir)
  if (existsSync(folder)) {
    for (const name of readdirSync(folder)) {
      if (!name.endsWith(extension)) continue
      const source = 'src/' + dir + '/' + name
      if (files.has(name)) throw new Error(`Conflicting resources ${source} and ${files.get(name)}`)
      files.set(name, source)
    }
  }
  return files
}

const scanRouteHooks = (
  root: string,
  dir: 'middleware' | 'loaders',
  hooks: Map<string, string>,
  registered?: ReadonlyMap<string, string>,
) => {
  const files = discover(root, dir, '.go.ts', registered)
  const modules: Record<string, string> = {}
  const pattern =
    dir === 'middleware' ? /^[a-zA-Z0-9][a-zA-Z0-9_-]*(?:\.global)?\.go\.ts$/ : /^[a-zA-Z0-9][a-zA-Z0-9_-]*\.go\.ts$/
  for (const name of [...files.keys()].sort()) {
    if (!pattern.test(name)) throw new Error(`Invalid ${dir} filename ${name}`)
    const source = files.get(name)!
    const file = 'src/' + dir + '/' + name
    if (hooks.has(source)) throw new Error(`Route hook source registered twice: ${source}`)
    hooks.set(source, file)
    modules[file] = readFileSync(path.join(root, source), 'utf8')
  }
  return modules
}

export const routeHook = (file: string) => {
  if (file.startsWith('src/middleware/')) return 'middleware'
  if (file.startsWith('src/loaders/')) return 'loader'
}

export const routeHookName = (file: string) => {
  const [filename, name] = file.split('#')
  const stem = path.basename(filename, '.go.ts') + (name ? '_' + name : '')
  const prefix = routeHook(file) === 'loader' ? 'RouteLoader' : 'Middleware'
  return prefix + stem.replace(/(^|[-_.]+)([a-zA-Z0-9])/g, (_, prefix, letter) => letter.toUpperCase())
}

// Keep the build plugin's optional bundler types out of application declarations.
type RouteNode = {
  path: string
  fullPath: string
  isPassThrough: boolean
  component: string | undefined
  components: ReadonlyMap<string, string>
  props: Readonly<Record<string, boolean>>
  name: string | false
  children: RouteNode[]
}

const componentPart = (part: string) =>
  part.replace(/(^|[-_]+)([a-zA-Z0-9])/g, (_, prefix, letter) => letter.toUpperCase())

// Vue Router discovers named exports on a lazy page module. Read only direct
// loader re-exports here so that scanning pages never evaluates user code.
const exportedLoaders = (block, filename: string, hooks: ReadonlyMap<string, string>) => {
  if (!block) return []
  const loaders: string[] = []
  const { program } = babelParse(block.content, { sourceType: 'module', plugins: ['typescript'] })
  for (const node of program.body) {
    if (node.type !== 'ExportNamedDeclaration' || !node.source || node.exportKind === 'type' || !node.specifiers.length)
      throw failure(node, 'Use direct named loader re-exports in the page module script')
    const source = path.join(path.dirname(filename), node.source.value.replace(/\.ts$/, '') + '.ts')
    const file = hooks.get(source)
    if (!file || routeHook(file) !== 'loader') throw failure(node, 'Re-export a shared loader from src/loaders')
    for (const spec of node.specifiers) {
      if (spec.type !== 'ExportSpecifier' || spec.exportKind === 'type')
        throw failure(spec, 'Use a named loader export')
      loaders.push(file + '#' + spec.local.name)
    }
  }
  return loaders
}

export const fileRoutes = (root: string, tree: { children: RouteNode[] }, resources?: RouteResources): Pages => {
  const layouts = new Map<string, string>()
  const layoutComponents = new Map<string, string>()
  for (const [file, source] of discover(root, 'layouts', '.go.vue', resources?.layouts)) {
    const name = path.basename(file, '.go.vue')
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw new Error(`Invalid layout filename ${file}`)
    const component = 'Layout' + componentPart(name)
    const previous = layoutComponents.get(component)
    if (previous) throw new Error(`Conflicting layout names ${previous} and ${file}`)
    layoutComponents.set(component, file)
    layouts.set(name, source)
  }
  const hooks = new Map<string, string>()
  const modules = {
    ...scanRouteHooks(root, 'middleware', hooks, resources?.middleware),
    ...scanRouteHooks(root, 'loaders', hooks),
  }
  const registeredPages = new Map<string, string>()
  for (const [name, source] of resources?.pages ?? []) {
    if (registeredPages.has(source)) throw new Error(`Page source registered twice: ${source}`)
    registeredPages.set(source, 'src/pages/' + name)
  }
  const routes: Route[] = []
  const components: Pages['components'] = {}

  const visit = (page: RouteNode) => {
    // Preserve componentless records for index links and param inheritance.
    const record = { path: page.path, children: page.children.map(visit) }
    if (page.isPassThrough) return record
    if (!page.component || page.components.size !== 1) {
      throw new Error(`Named views are unsupported at ${page.fullPath}`)
    }
    const file = relative(root, page.component).split(sep).join('/')
    const filename = registeredPages.get(file) ?? file
    try {
      if (!filename.startsWith('src/pages/') || !filename.endsWith('.go.vue')) {
        throw new Error('Expected src/pages/**/*.go.vue')
      }
      const parts = filename.slice('src/pages/'.length, -'.go.vue'.length).split('/')
      const source = readFileSync(page.component, 'utf8')
      const { descriptor, errors } = parse(source, { filename })
      if (errors.length) throw errors[0]
      const blocks = descriptor.customBlocks.filter(block => block.type === 'route')
      if (blocks.length) {
        const [block] = blocks
        if (blocks.length !== 1 || block.src || block.lang !== 'json') {
          throw new Error('Use one inline <route lang="json"> block')
        }
        const config = JSON.parse(block.content)
        if (
          !config ||
          Array.isArray(config) ||
          typeof config !== 'object' ||
          Object.keys(config).some(k => k !== 'name' && k !== 'props') ||
          ('name' in config && (typeof config.name !== 'string' || !config.name)) ||
          ('props' in config && typeof config.props !== 'boolean')
        ) {
          throw new Error('Only a literal name and boolean props are supported in a page route block')
        }
      }

      const component = 'Page' + parts.map(part => componentPart(pagePart(part))).join('')
      if (components[component]) {
        throw new Error(`Conflicting page component name with ${components[component].filename}`)
      }
      const macro = pageMacro(file, descriptor.scriptSetup, hooks, blocks)
      const exported = exportedLoaders(descriptor.script, file, hooks)
      const loaders = [...new Set([...(macro?.loaders ?? []), ...exported])]
      if (loaders.length && macro?.loader) throw new Error('Use loaders for all navigation reads on this page')
      const layoutName = macro?.meta?.layout ?? (layouts.has('default') ? 'default' : undefined)
      let layout: string | undefined
      if (layoutName !== undefined && layoutName !== false) {
        if (typeof layoutName !== 'string' || !layouts.has(layoutName)) throw new Error(`Unknown layout ${layoutName}`)
        const filename = layouts.get(layoutName)!
        layout = 'Layout' + componentPart(layoutName)
        components[layout] ??= {
          filename,
          outputFilename: `src/layouts/${layoutName}.go.vue`,
          source: readFileSync(path.join(root, filename), 'utf8'),
        }
      }
      components[component] = {
        filename: file,
        outputFilename: filename,
        source,
        macro: macro?.imports,
        exportsLoaders: exported.length > 0,
      }
      if (!page.name) throw new Error('Expected a named page')
      addRoute(routes, {
        name: page.name,
        meta: macro?.meta,
        layout,
        loader: macro?.loader,
        loaders: loaders.length ? loaders : undefined,
        pattern: page.fullPath,
        component,
        file: filename,
        props: !!page.props.default,
      })
      return { ...record, name: page.name, component: {} }
    } catch (error) {
      throw new Error(`${filename}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
  }

  const records = tree.children.map(visit)
  if (!routes.length) throw new Error('Expected at least one *.go.vue page under src/pages')
  const ordered = rank(routes, records)
  const globals = Object.keys(modules).filter(name => name.endsWith('.global.go.ts'))
  const rules = new Map(
    ordered.map(r => [
      r.name,
      [...(components[r.component].macro?.values() ?? [])].filter(file => routeHook(file) === 'middleware'),
    ]),
  )
  for (const r of ordered) {
    r.middleware = [...new Set([...globals, ...r.ancestors.flatMap(name => rules.get(name)!), ...rules.get(r.name)!])]
  }
  // Registered names determine Go symbols and ordering. Relative imports belong to the source file.
  const hookSources = new Map([...hooks].map(([source, file]) => [file, source]))
  return { routes: ordered, components, modules, layouts, hookSources }
}

export const routeTable = (routes, components) => {
  const strings = items => `[]string{${items.map(quote).join(', ')}}`
  const records = routes.map(
    ({
      name,
      component,
      file,
      segments,
      pattern,
      ancestors,
      index,
      indexChildren,
      parentKeys,
      middleware,
      loader,
      loaders,
    }) => {
      const source = components[component]
      if ((source?.outputFilename ?? source?.filename) !== file) {
        throw new Error(`Unregistered route component ${component} from ${file}`)
      }
      const fields = [`Name: ${quote(name)}`, `Pattern: ${quote(pattern)}`, `Segments: ${strings(segments)}`]
      if (ancestors.length) fields.push(`Ancestors: ${strings(ancestors)}`)
      if (middleware?.length) {
        fields.push(`Middleware: []router.Middleware{${middleware.map(routeHookName).join(', ')}}`)
      }
      if (loader) fields.push(`Loader: ${routeHookName(loader)}`)
      if (loaders?.length) fields.push(`Loader: router.Loaders(${loaders.map(routeHookName).join(', ')})`)
      if (index) fields.push('Index: true')
      if (indexChildren.length) fields.push(`IndexChildren: ${strings(indexChildren)}`)
      if (parentKeys) fields.push(`ParentKeys: ${parentKeys}`)
      return `{${fields.join(', ')}},`
    },
  )
  return `var routeTable = router.NewTable([]router.Record{
${records.join('\n')}
})

func MatchRoute(path string) *router.Route {
  return routeTable.Match(path)
}`
}

// RouterView provides its route depth to the whole rendered subtree. Track
// that through ordinary component imports, including extracted layout shells.
export const bindOutlets = (routes: RankedRoute[], components: Record<string, PreparedComponent>) => {
  const visit = (component, parent) => {
    const setup = components[component]?.setup
    if (!setup) return
    setup.outlets ??= new Set()
    if (setup.outlets.has(parent)) return
    setup.outlets.add(parent)
    for (const child of setup.children.values()) visit(child, parent)
  }

  const children = new Set(
    routes.flatMap(route => (route.layout ? [route.component, route.layout] : [route.component])),
  )
  for (const { setup } of Object.values(components)) {
    for (const child of setup?.children.values() ?? []) children.add(child)
  }

  for (const [name, spec] of Object.entries(components)) {
    if (spec.exported || !children.has(name)) visit(name, null)
  }

  for (const route of routes) {
    visit(route.component, route.name)
    if (route.layout) visit(route.layout, route.name)
  }
}

const locations = (routes, outlets) => {
  if (!outlets || outlets.has(null)) return routes
  return routes.filter(r => outlets.has(r.name) || r.ancestors.some(name => outlets.has(name)))
}

// One switch arm per distinct target and props contract. The layout sees
// the complete params of the current location, just like Vue's props: true.
export const viewCases = (routes: RankedRoute[], outlets = new Set<string | null>([null])) => {
  const groups = new Map()
  const byName = new Map(routes.map(r => [r.name, r]))

  for (const route of locations(routes, outlets)) {
    const chain = [null, ...route.ancestors, route.name]
    const parents = chain.filter(name => outlets.has(name))
    if (parents.length > 1) {
      throw new Error(
        `RouterView is used at multiple depths on route ${route.name}. Use a separate layout component for each depth`,
      )
    }

    const next = chain[chain.indexOf(parents[0]) + 1]
    if (!next) continue
    const { component, props, layout } = byName.get(next)!
    const params = props ? route.keys : []
    const key = JSON.stringify([component, params])
    if (!groups.has(key)) groups.set(key, { component, params, layout, names: [] })
    groups.get(key).names.push(route.name)
  }

  return groups.values()
}

export const paramType = ({ repeatable, optional }) => {
  return (repeatable ? '[]string' : 'string') + (optional ? '|undefined' : '')
}

export const linkProps = (routes, outlets, props, slots, compile) => {
  requireDefaultSlot(slots, 'RouterLink')

  const to = fields(props, ['to', 'key'], 'RouterLink').get('to')
  if (!to) throw new Error('RouterLink requires a named :to destination')
  return destination(to, routes, outlets, compile, 'RouterLink')
}

export const destination = (to, routes: RankedRoute[], outlets, compile, label: string) => {
  const dest = fields(to, ['name', 'params'], label + ' destination')
  const route = routes.find(r => r.name === dest.get('name')?.value)
  if (!route) throw failure(to, label + ' needs a known literal route name')
  const keysByName = new Map(route.keys.map(key => [key.name, key]))
  const params = dest.has('params') ? fields(dest.get('params'), [...keysByName.keys()], label + ' params') : new Map()

  for (const { name, optional, repeatable } of route.keys) {
    if (optional) continue
    const value = params.get(name)
    if (value?.value === '' || value?.elements?.length === 0) throw new Error(`Empty ${label} param ${name}`)
    if (value) continue
    const inherited =
      label === 'RouterLink' &&
      locations(routes, outlets).every(r =>
        r.keys.some(k => k.name === name && !k.optional && k.repeatable === repeatable),
      )
    if (!inherited) throw failure(to, `Missing ${label} param ${name}`)
  }

  const pairs = Array.from(params, ([key, value]) => {
    const param = keysByName.get(key)!
    // Vue Router uses null to clear a parameter inherited from a parent.
    if (param.optional && value.type === 'NullLiteral') return `${quote(key)}: nil`
    const code = compile(value, paramType(param))
    if (param.optional) {
      const wrapper = param.repeatable ? 'List' : 'Scalar'
      return `${quote(key)}: router.${wrapper}(${code})`
    }

    const data = param.repeatable ? code : `{${code}}`
    return `${quote(key)}: ${data}`
  })
  return [quote(route.name), pairs.length ? `router.Params{${pairs.join(', ')}}` : 'nil']
}
