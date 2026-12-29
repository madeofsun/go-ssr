import type { Plugin } from 'vite'
import type { IntegrationOptions } from '@go-ssr/compiler'
import { integrationRegistry, type IntegrationRegistry } from '@go-ssr/compiler/core'
import type { Pages } from './router.js'
import { readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import { sharedPlugin, type ServiceType } from './plugins.js'
import { widgetImport, plainVue } from './client-only.js'
import { boundaryGraph, checkEdge, checkSource, clean, nativeModules, side } from './boundaries.js'
import { transformLoaders, transformSetup } from './setup.js'

type BoundaryAPI = {
  registerPages(pages: Pages): void
  registerInjections(read: () => ReadonlyMap<string, ServiceType>): void
  registerPlugin(file: string): void
  registerMiddleware(file: string, name: string): void
  componentIdGenerator(
    file: string,
    source: string,
    production: boolean | undefined,
    hash: (input: string) => string,
  ): string
}

// Enforce the resolved graph too. This covers extensionless paths, aliases,
// dynamic chunks, and raw imports even if a transform creates the edge.
export const vueGoBoundaries = (options: IntegrationOptions = {}): Plugin<BoundaryAPI> & { api: BoundaryAPI } => {
  let registry: IntegrationRegistry
  let injections: (() => ReadonlyMap<string, ServiceType>) | undefined
  let root: string
  let target: 'client' | 'server'
  let pageRoutes: Pages['routes'] | undefined
  const plugins = new Set<string>()
  const middleware = new Map<string, string>()
  const clientImports = new Map()
  const originals = new Map<string, string>()
  const widgets = new Set()
  let graph = boundaryGraph()

  const local = (id?: string) => {
    if (!id || !path.isAbsolute(id)) return
    const source = path.relative(root, clean(id))
    if (plugins.has(source) || middleware.has(source)) return source
    if (id.includes('/node_modules/')) return
    // Linked workspace packages can be outside the Vite app root.
    return source
  }

  const checkTarget = (id: string) => {
    const file = local(id)
    if (!file) return
    if (plainVue(file) && !widgets.has(file)) {
      throw new Error(`${file}:1:1: Plain Vue components require a ClientOnly default slot`)
    }
    if (side(file) !== 'shared' && side(file) !== target) {
      throw new Error(`${file}:1:1: ${side(file)}-only code reached the ${target} build`)
    }
  }

  return {
    name: 'vue-go-boundaries',
    enforce: 'pre',
    // Vue hashes the source for scoped CSS. Use the same input on both builds.
    api: {
      registerInjections(read) {
        injections = read
      },
      registerPlugin(file) {
        plugins.add(file)
      },
      registerMiddleware(file, name) {
        middleware.set(file, 'src/middleware/' + name)
      },
      registerPages(pages) {
        pageRoutes = pages.routes
      },
      componentIdGenerator(file, source, production, hash) {
        return hash(file + (production ? (originals.get(file) ?? source) : ''))
      },
    },
    buildStart() {
      clientImports.clear()
      originals.clear()
      widgets.clear()
      graph = boundaryGraph()
    },
    configResolved(config) {
      root = clean(config.root)
      registry = integrationRegistry({ ...options, root: options.root ?? root }, nativeModules)
      target = config.build.ssr ? 'server' : 'client'
    },
    watchChange(id, { event }) {
      if (event !== 'delete') return
      const file = local(id)
      if (!file) return

      graph.invalidate(file)
      clientImports.delete(file)
      originals.delete(file)
      widgets.delete(file)
    },
    transform(code, id) {
      const importer = local(id)
      if (!importer || id.includes('?')) return
      const file = middleware.get(importer) ?? importer
      if (!/\.(?:vue|[cm]?[jt]s)$/.test(file)) return
      checkTarget(id)
      if ((file.startsWith('src/plugins/') && file.endsWith('.go.ts')) || plugins.has(file)) {
        sharedPlugin(file, code)
        return
      }
      const {
        source,
        clientSource,
        clientImports: browserDeps,
        store,
        routes,
      } = checkSource(file, code, undefined, graph, registry, importer)
      if (target === 'client') clientImports.set(importer, browserDeps)
      const input = target === 'client' ? clientSource : source

      if (file.endsWith('.go.vue')) {
        // Vue Router may inject parameter types even on otherwise untouched pages.
        originals.set(file, code)
        const transformed = transformSetup(file, source, input)
        if (transformed || input !== code) {
          return transformed ?? { code: input, map: null }
        }
      }

      if (file.endsWith('.go.ts')) {
        if (store || routes) return input !== code ? { code: input, map: null } : undefined
        return (
          transformLoaders(
            file,
            source,
            input,
            dep => {
              const filename = path.join(root, dep)
              this.addWatchFile(filename)
              return readFileSync(filename, 'utf8')
            },
            pageRoutes,
            registry,
            importer,
            injections,
          ) ?? (input !== code ? { code: input, map: null } : undefined)
        )
      }
    },
    async resolveId(source, importer, options) {
      // Vite scans raw SFC imports before transform classifies browser-only
      // code. Validate edges during normal resolution with those facts available.
      if ('scan' in options && options.scan) return

      const file = local(importer)
      if (!file || source.startsWith('\0') || !/\.(?:vue|[cm]?[jt]s)$/.test(file)) return
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      const dep = local(resolved?.id)
      if (dep) {
        const browser = clientImports.get(file)?.has(source)
        const widget = browser && file.endsWith('.go.vue') && widgetImport(source)
        checkEdge(file, dep, '1:1', { resolved: true, browser, widget })
        if (plainVue(dep)) widgets.add(dep)
      }

      return resolved
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'chunk') Object.keys(chunk.modules).forEach(checkTarget)
      }
    },
  }
}
