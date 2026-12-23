import { fileURLToPath } from 'node:url'
import { createRoutesContext, resolveOptions } from 'vue-router/unplugin'
import { fileRoutes } from './router.mjs'

// Vite and the standalone Go generator use the same Vue Router scanner.
export function routing(root, collect) {
  if (root instanceof URL) root = fileURLToPath(root)
  return {
    root,
    routesFolder: 'src/pages',
    caseSensitive: true,
    extensions: ['.go.vue'],
    importMode: 'sync',
    dts: 'dist/typed-router.d.ts',
    watch: false,
    beforeWriteFiles(tree) {
      const pages = fileRoutes(root, tree)
      collect?.(pages)
    },
  }
}

export async function scanPages({ root, check = false }) {
  let pages
  const options = routing(root, result => {
    pages = result
  })
  if (check) options.dts = false
  await createRoutesContext(resolveOptions(options)).scanPages(false)
  return pages
}
