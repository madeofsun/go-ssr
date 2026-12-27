import { fileURLToPath } from 'node:url'
import { createRoutesContext, resolveOptions, type Options } from 'vue-router/unplugin'
import { fileRoutes, type Pages } from './router.js'

// Vite and the standalone Go generator use the same Vue Router scanner.
export const routing = (root: URL | string, collect?: (pages: Pages) => void): Options => {
  const directory = root instanceof URL ? fileURLToPath(root) : root
  return {
    root: directory,
    routesFolder: 'src/pages',
    caseSensitive: true,
    extensions: ['.go.vue'],
    importMode: 'sync',
    dts: '.go-ssr/typed-router.d.ts',
    watch: false,
    beforeWriteFiles(tree) {
      const pages = fileRoutes(directory, tree)
      collect?.(pages)
    },
  }
}

type ScanOptions = {
  root: URL | string
  check?: boolean
}

export const scanPages = async ({ root, check = false }: ScanOptions): Promise<Pages> => {
  let pages: Pages | undefined
  const options = routing(root, result => {
    pages = result
  })
  if (check) options.dts = false
  await createRoutesContext(resolveOptions(options)).scanPages(false)
  if (!pages) throw new Error('Vue Router did not produce a page tree')
  return pages
}
