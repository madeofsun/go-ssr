import { posix as path } from 'node:path'
import { checkEdge, checkSource, clean, side } from './boundaries.mjs'
import { transformLoaders, transformSetup } from './setup.mjs'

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
      }
      if (file.endsWith('.go.vue')) {
        const input = target === 'client' ? code : source
        const transformed = transformSetup(file, input)
        if (transformed || input !== code) {
          originals.set(file, code)
          return transformed ?? { code: input, map: null }
        }
      }
      if (file.endsWith('.go.ts')) return transformLoaders(file, code)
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
