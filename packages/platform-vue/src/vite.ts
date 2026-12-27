import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  isCSSRequest,
  mergeConfig,
  normalizePath,
  type DevEnvironment,
  type HtmlTagDescriptor,
  type Plugin,
  type UserConfig,
} from 'vite'
import vue from '@vitejs/plugin-vue'
import VueRouter from 'vue-router/vite'
import { babelParse, MagicString, parse } from 'vue/compiler-sfc'
import { vueGoBoundaries, vueGoDev, type CompilerIntegration, type RouteImportMode } from '@go-ssr/compiler-vue'
import { routing, type Pages } from '@go-ssr/compiler-vue/routing'
import { licenseNotices } from './notices.js'
import { embeddedAssets } from './assets.js'
import { routeAssets } from './route-assets.js'
import type { ProjectResources, ResolvedProject } from './project.js'

export type { CompilerIntegration, ComponentIntegration } from '@go-ssr/compiler-vue'

type Options = {
  root: URL
  resources?: ProjectResources
  integrations?: readonly CompilerIntegration[]
  tags?: string[]
  watch?: string[]
  generator?: string
  inputs?: string[]
  platformDir?: string
  clientEntry?: string
  notices?: Record<string, URL>
  precompress?: boolean
  importMode?: RouteImportMode
}

// Walk the client imports in evaluation order so the first paint has the same
// cascade as hydration. Vite reuses these links for CSS updates via their IDs.
const devStyles = async (client: DevEnvironment, entry: string) => {
  const links: HtmlTagDescriptor[] = []
  const seen = new Set<string>()

  const visit = async (url: string) => {
    if (seen.has(url)) return
    seen.add(url)

    await client.transformRequest(url)
    const mod = await client.moduleGraph.getModuleByUrl(url)
    if (!mod) return

    for (const dep of mod.importedModules) {
      if (!isCSSRequest(dep.url)) {
        await visit(dep.url)
        continue
      }

      if (!dep.id || seen.has(dep.url) || /[?&](?:inline|raw|url)\b/.test(dep.url)) continue
      seen.add(dep.url)
      links.push({
        tag: 'link',
        attrs: { rel: 'stylesheet', href: dep.url, 'data-vite-dev-id': dep.id },
        injectTo: 'head',
      })
    }
  }

  await visit(entry)
  return links
}

const viewModule = 'virtual:go-ssr/router-view'

const layoutModule = 'virtual:go-ssr/layout/'

const pageViews = (root: URL, pages: () => Pages): Plugin => ({
  name: 'go-ssr-page-views',
  enforce: 'pre',
  resolveId(id) {
    if (id === viewModule || id.startsWith(layoutModule)) return '\0' + id
  },
  load(id) {
    if (id === '\0' + viewModule) {
      return `import { createPageView } from '@go-ssr/platform-vue'
export const layouts = Object.create(null)
export const RouterView = createPageView(layouts, import.meta.env.SSR)`
    }
    if (!id.startsWith('\0' + layoutModule)) return
    const name = id.slice(layoutModule.length + 1)
    const source = normalizePath(resolve(realpathSync(root), pages().layouts.get(name)!))
    return `import Layout from ${JSON.stringify(source)}
import { layouts } from ${JSON.stringify(viewModule)}
layouts[${JSON.stringify(name)}] = Layout`
  },
  transform(code, id) {
    if (!id.endsWith('.go.vue') || !code.includes('RouterView')) return
    const setup = parse(code, { filename: id }).descriptor.scriptSetup
    if (!setup) return
    const { program } = babelParse(setup.content, { sourceType: 'module', plugins: ['typescript'] })
    const output = new MagicString(code)
    const offset = setup.loc.start.offset
    for (const node of program.body) {
      if (node.type !== 'ImportDeclaration' || node.source.value !== 'vue-router' || node.importKind === 'type')
        continue
      const view = node.specifiers.find(
        spec =>
          spec.type === 'ImportSpecifier' &&
          spec.importKind !== 'type' &&
          spec.imported.type === 'Identifier' &&
          spec.imported.name === 'RouterView',
      )
      if (!view) continue
      const other = node.specifiers
        .filter(spec => spec !== view)
        .map(spec => setup.content.slice(spec.start!, spec.end!))
      const original = other.length ? `import { ${other.join(', ')} } from 'vue-router'\n` : ''
      output.overwrite(
        offset + node.start!,
        offset + node.end!,
        `${original}import { RouterView as ${view.local.name} } from ${JSON.stringify(viewModule)}`,
      )
    }
    if (output.hasChanged()) return { code: output.toString(), map: output.generateMap({ hires: true }) }
  },
})

export const vueGo = ({
  root,
  resources,
  generator,
  inputs,
  integrations,
  tags = [],
  watch = [],
  notices = {},
  precompress = true,
  importMode = 'async',
  platformDir = 'platform',
  clientEntry = `/${platformDir}/entry-client.ts`,
}: Options): UserConfig => {
  const boundaries = vueGoBoundaries({ root, integrations })
  const layouts = new Map<string, string>()
  let pages: Pages
  for (const [name, file] of resources?.plugins ?? []) {
    if (name.endsWith('.go.ts')) boundaries.api.registerPlugin(file)
  }
  for (const [name, file] of resources?.middleware ?? []) boundaries.api.registerMiddleware(file, name)
  return {
    root: fileURLToPath(root),
    clearScreen: false,
    plugins: [
      // Capture original sources for scoped CSS before the router injects props.
      boundaries,
      pageViews(root, () => pages),
      {
        name: 'go-ssr-page-layout',
        enforce: 'post',
        transform(code, id) {
          const layout = layouts.get(id)
          if (!layout) return
          // The page imports its layout before Vue Router renders it, so the
          // route manifest includes its chunks and styles without a second fetch.
          const output = new MagicString(code)
          output.prepend(`import ${JSON.stringify(layoutModule + layout)}\n`)
          return { code: output.toString(), map: output.generateMap({ hires: true }) }
        },
      },
      VueRouter(
        routing(
          root,
          scanned => {
            pages = scanned
            boundaries.api.registerPages(pages)
            layouts.clear()
            for (const { meta, component } of pages.routes) {
              if (typeof meta?.layout !== 'string') continue
              const file = pages.components[component].filename
              layouts.set(normalizePath(resolve(realpathSync(root), file)), meta.layout)
            }
          },
          resources,
          importMode,
        ),
      ),
      vue({
        features: { componentIdGenerator: boundaries.api.componentIdGenerator },
        template: { compilerOptions: { comments: false } },
      }),
      {
        name: 'vue-go-dev-styles',
        apply: 'serve',
        transformIndexHtml(_, { server }) {
          if (server) return devStyles(server.environments.client, clientEntry)
        },
      },
      licenseNotices(notices),
      embeddedAssets(precompress),
      routeAssets(() => pages, importMode, resources?.pages),
      vueGoDev({ tags, watch, platformDir, generator, inputs }),
    ],
    optimizeDeps: { include: ['vue', 'pinia', 'vue-router', 'vue-router/experimental'] },
    define: { __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: true },
  }
}

const moduleStyles = (entry: string, css: string[]): Plugin => ({
  name: 'go-ssr-module-styles',
  enforce: 'pre',
  transform(code, id) {
    if (id !== entry) return
    return css.map(file => `import ${JSON.stringify(normalizePath(file))}`).join('\n') + '\n' + code
  },
})

export const projectVite = (project: ResolvedProject): UserConfig => {
  const { root, vite, pages, layouts, middleware, plugins, css, viteConfig } = project

  const clientEntry = vite?.clientEntry ?? `/${vite?.platformDir ?? 'platform'}/entry-client.ts`
  const watch = [...(vite?.watch ?? []), ...(project.watch ?? [])]
  const config = vueGo({
    root,
    ...vite,
    clientEntry,
    watch,
    inputs: [...(vite?.inputs ?? []), ...[...plugins.values()].filter(file => !file.startsWith('.go-ssr/'))],
    importMode: project.importMode,
    integrations: project.integrations,
    resources: { pages, layouts, middleware, plugins },
  })
  if (css.length) {
    const entry = normalizePath(resolve(realpathSync(root), clientEntry.replace(/^\//, '')))
    config.plugins?.push(moduleStyles(entry, css))
  }
  return { ...mergeConfig(config, viteConfig), root: config.root }
}
