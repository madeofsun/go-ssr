import { existsSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRoutesContext, resolveOptions, type Options } from 'vue-router/unplugin'
import { fileRoutes, type Pages, type RouteImportMode, type RouteResources } from './router.js'

export type { Pages } from './router.js'

// Vite and the standalone Go generator use the same Vue Router scanner.
export const routing = (
  root: URL | string,
  collect?: (pages: Pages) => void,
  resources?: RouteResources,
  importMode: RouteImportMode = 'async',
): Options => {
  const directory = root instanceof URL ? fileURLToPath(root) : root
  const folders = Array.from(resources?.pages ?? [], ([name, source]) => {
    const local = 'src/pages/' + name
    if (existsSync(resolve(directory, local))) throw new Error(`Conflicting pages ${local} and ${source}`)
    const filename = resolve(directory, source)
    if (!existsSync(filename) || !source.endsWith('.go.vue')) throw new Error(`Expected page source ${source}`)
    return {
      src: dirname(filename),
      filePatterns: [basename(source, '.go.vue').replace(/[[\]()*?{}!+@]/g, '\\$&')],
      path: () => name,
    }
  })
  return {
    root: directory,
    routesFolder: ['src/pages', ...folders],
    caseSensitive: true,
    extensions: ['.go.vue'],
    importMode,
    dts: '.go-ssr/typed-router.d.ts',
    watch: false,
    beforeWriteFiles(tree) {
      const pages = fileRoutes(directory, tree, resources)
      collect?.(pages)
    },
  }
}

type ScanOptions = {
  root: URL | string
  check?: boolean
  dts?: string
  resources?: RouteResources
}

export const scanPages = async ({ root, check = false, dts, resources }: ScanOptions): Promise<Pages> => {
  let pages: Pages | undefined
  const options = routing(
    root,
    result => {
      pages = result
    },
    resources,
  )
  if (dts) options.dts = dts
  if (check) options.dts = false
  await createRoutesContext(resolveOptions(options)).scanPages(false)
  if (!pages) throw new Error('Vue Router did not produce a page tree')
  return pages
}
