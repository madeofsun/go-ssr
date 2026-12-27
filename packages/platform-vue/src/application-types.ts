import { existsSync, globSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { scanPages } from '@go-ssr/compiler-vue/routing'

type Pages = Awaited<ReturnType<typeof scanPages>>

const union = (names: string[]) =>
  names
    .sort()
    .map(name => JSON.stringify(name))
    .join(' | ') || 'never'

export const writeApplicationTypes = (root: URL, pages: Pages) => {
  const plugins = globSync('src/plugins/*.ts', { cwd: root })
    .filter(file => !file.endsWith('.d.ts'))
    .sort()
  const provided = (files: string[]) =>
    files.map(file => `Provided<typeof import(${JSON.stringify('../' + file.slice(0, -3))}).default>`).join(' & ') ||
    'object'
  const shared = plugins.filter(file => file.endsWith('.go.ts') || existsSync(new URL(file.slice(0, -3) + '.go', root)))
  const middleware = Object.keys(pages.modules).map(file => basename(file, '.go.ts'))
  const metadata = pages.routes.map(route => `  ${JSON.stringify(route.name)}: ${JSON.stringify(route.meta ?? {})}`)
  const config = existsSync(new URL('go-ssr.config.ts', root))
    ? "typeof import('../go-ssr.config').default"
    : "import('@go-ssr/platform-vue/project').Project"
  const contents = `import type { RouteNamedMap } from 'vue-router/auto-routes'

export type RouteName = keyof RouteNamedMap
export type LayoutName = ${union(pages.layouts)}
export type MiddlewareName = ${union(middleware)}
export type Configuration = ${config}
export type PageMetadata = {
${metadata.join('\n')}
}

type Provided<T> = T extends { setup: (...args: never[]) => infer R }
  ? Awaited<R> extends { provide: infer P } ? P : object
  : object

export type SharedContext = ${provided(shared)}
export type BrowserContext = ${provided(plugins)}

declare module 'vue-router' {
  interface RouteMeta {
    layout?: LayoutName | false
  }
}
`
  mkdirSync(new URL('.go-ssr/', root), { recursive: true })
  writeFileSync(new URL('.go-ssr/application.d.ts', root), contents)
}
