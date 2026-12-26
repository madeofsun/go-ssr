import type { Plugin } from 'vite'
import type { Pages } from './router.js'
import { readFileSync } from 'node:fs'
import { posix as path } from 'node:path'
import { widgetImport, plainVue } from './client-only.js'
import { boundaryGraph, checkEdge, checkSource, clean, side } from './boundaries.js'
import { loaderEdits } from './transforms.js'
import { transformLoaders, transformSetup } from './setup.js'

type BoundaryAPI = {
  registerPages(pages: Pages): void
  componentIdGenerator(
    file: string,
    source: string,
    production: boolean | undefined,
    hash: (input: string) => string,
  ): string
}

// Enforce the resolved graph too. This covers extensionless paths, aliases,
// dynamic chunks, and raw imports even if a transform creates the edge.
export const vueGoBoundaries = (): Plugin<BoundaryAPI> & { api: BoundaryAPI } => {
  let root: string
  let target: 'client' | 'server'
  let pageRoutes: Pages['routes'] | undefined
  const clientImports = new Map()
  const originals = new Map<string, string>()
  const widgets = new Set()
  let graph = boundaryGraph()

  const local = (id?: string) => {
    if (!id || !path.isAbsolute(id) || id.includes('/node_modules/')) return
    // Linked workspace packages can be outside the Vite app root.
    return path.relative(root, clean(id))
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
      const file = local(id)
      if (!file || id.includes('?') || !/\.(?:vue|[cm]?[jt]s)$/.test(file)) return
      checkTarget(id)
      const {
        source,
        clientSource,
        clientImports: browserDeps,
        store,
        routes,
      } = checkSource(file, code, undefined, graph)
      if (target === 'client') clientImports.set(file, browserDeps)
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
        if (store?.initialize) {
          const edits = loaderEdits(input, file)
          edits.initialize(store.initialize.fn)
          edits.call(store.initialize.call)
          return edits.result()
        }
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
