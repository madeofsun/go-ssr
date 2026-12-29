import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { PluginFiles } from './plugin-files.js'
import { basename } from 'node:path'
import type { scanPages } from '@go-ssr/compiler-vue/routing'

type Pages = Awaited<ReturnType<typeof scanPages>>

const union = (names: string[]) =>
  names
    .sort()
    .map(name => JSON.stringify(name))
    .join(' | ') || 'never'

export const writeApplicationTypes = (root: URL, pages: Pages, plugins: PluginFiles, check: boolean) => {
  const browser = [...plugins.browser.values()]
  const shared = [...plugins.browser].filter(([name]) => !name.endsWith('.client.ts')).map(([, file]) => file)
  const provided = (files: string[]) =>
    files.map(file => `Provided<typeof import(${JSON.stringify('../' + file.slice(0, -3))}).default>`).join(' & ') ||
    'object'
  // Resolving all providers as interface bases creates a type cycle when one setup reads another.
  const services = [...plugins.providers].map(([name, file]) => {
    const key = JSON.stringify(name)
    return `    ${key}: ${provided([file])}[${key}]`
  })
  const middleware = Object.keys(pages.modules)
    .filter(file => file.startsWith('src/middleware/'))
    .map(file => basename(file, '.go.ts'))
  const metadata = pages.routes.map(route => `  ${JSON.stringify(route.name)}: ${JSON.stringify(route.meta ?? {})}`)
  const config = existsSync(new URL('go-ssr.config.ts', root))
    ? "typeof import('../go-ssr.config').default"
    : "import('@go-ssr/platform-vue/project').Project"
  const contents = `import type { RouteNamedMap } from 'vue-router/auto-routes'

export type RouteName = keyof RouteNamedMap
export type LayoutName = ${union([...pages.layouts.keys()])}
export type MiddlewareName = ${union(middleware)}
export type Configuration = ${config}
export type PageMetadata = {
${metadata.join('\n')}
}

type Provided<T> = T extends { setup: (...args: never[]) => infer R }
  ? Awaited<R> extends { provide: infer P } ? P : object
  : object

export type SharedContext = ${provided(shared)}
export type BrowserContext = ${provided(browser)}

declare global {
  const $injections: Readonly<SharedContext>
}

declare module 'vue' {
  interface ComponentCustomProperties {
    readonly $injections: Readonly<SharedContext>
  }
}

declare module '@go-ssr/platform-vue' {
  interface PluginServices {
${services.join('\n')}
  }
}

declare module 'vue-router' {
  interface RouteMeta {
    layout?: LayoutName | false
    key?: 'path' | 'fullPath' | false
    keepAlive?: boolean
  }
}
`
  const assets = new URL('.go-ssr/assets.d.ts', root)
  const declaration = `declare module '*?preload' {
  const url: string
  export default url
}
`
  if (!existsSync(assets) || readFileSync(assets, 'utf8') !== declaration) {
    if (check) throw new Error('Stale declaration: .go-ssr/assets.d.ts')
    mkdirSync(new URL('.go-ssr/', root), { recursive: true })
    writeFileSync(assets, declaration)
  }
  const file = new URL('.go-ssr/application.d.ts', root)
  if (existsSync(file) && readFileSync(file, 'utf8') === contents) return
  if (check) throw new Error('Stale declaration: .go-ssr/application.d.ts')

  mkdirSync(new URL('.go-ssr/', root), { recursive: true })
  writeFileSync(file, contents)
}
