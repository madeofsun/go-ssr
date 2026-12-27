import type { RouteImportMode } from '@go-ssr/compiler-vue'
import type { Pages } from '@go-ssr/compiler-vue/routing'
import type { Manifest, Plugin, ResolvedConfig } from 'vite'
import { isIndexedAsset } from './assets.js'

type Files = {
  modules: Set<string>
  styles: Set<string>
}

type RouteAssets = {
  modules: string[]
  styles: string[]
}

const files = (manifest: Manifest, entries: string[]): Files => {
  const modules = new Set<string>()
  const styles = new Set<string>()
  const seen = new Set<string>()
  const visit = (key: string) => {
    if (seen.has(key)) return
    seen.add(key)

    const chunk = manifest[key]
    for (const dependency of chunk.imports ?? []) visit(dependency)
    modules.add(chunk.file)
    for (const css of chunk.css ?? []) styles.add(css)
  }

  for (const entry of entries) visit(entry)
  return { modules, styles }
}

const assetsByRoute = (
  manifest: Manifest,
  pages: Pages,
  registered: ReadonlyMap<string, string>,
  base: string,
): Record<string, RouteAssets> => {
  const shell = files(manifest, Object.hasOwn(manifest, 'index.html') ? ['index.html'] : [])
  const byName = new Map(
    pages.routes.map(route => [route.name, registered.get(route.file.slice('src/pages/'.length)) ?? route.file]),
  )
  const urls = (paths: Set<string>, existing: Set<string>) => {
    const result: string[] = []
    for (const path of paths) {
      if (existing.has(path)) continue
      if (!isIndexedAsset(path)) throw new Error(`Cannot serve route asset from the Go asset index: ${path}`)
      result.push(base + path)
    }
    return result
  }

  return Object.fromEntries(
    pages.routes.map(route => {
      const match = [...route.ancestors, route.name]
        .map(name => byName.get(name)!)
        .filter(key => Object.hasOwn(manifest, key))
      const { modules, styles } = files(manifest, match)
      return [route.name, { modules: urls(modules, shell.modules), styles: urls(styles, shell.styles) }]
    }),
  )
}

export const routeAssets = (
  pages: () => Pages,
  importMode: RouteImportMode,
  registered: ReadonlyMap<string, string> = new Map(),
): Plugin => {
  let config: ResolvedConfig

  return {
    name: 'go-ssr-route-assets',
    apply: (config, env) => env.command === 'build' && !env.isSsrBuild && !config.build?.ssr,
    config: config => ({ build: { manifest: config.build?.manifest || true } }),
    configResolved(resolved) {
      config = resolved
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const name = typeof config.build.manifest === 'string' ? config.build.manifest : '.vite/manifest.json'
        const manifest = bundle[name]
        if (manifest?.type !== 'asset') return

        const routes =
          importMode === 'async'
            ? assetsByRoute(JSON.parse(manifest.source.toString()) as Manifest, pages(), registered, config.base)
            : {}

        this.emitFile({ type: 'asset', fileName: 'route-assets.json', source: JSON.stringify(routes) })
      },
    },
  }
}
