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
import { babelParse, MagicString, walkIdentifiers } from 'vue/compiler-sfc'
import { vueGoBoundaries, vueGoDev, type CompilerIntegration, type RouteImportMode } from '@go-ssr/compiler-vue'
import { routing, type Pages } from '@go-ssr/compiler-vue/routing'
import { discoverPlugins } from './plugin-files.js'
import { licenseNotices } from './notices.js'
import { embeddedAssets, preloadImports } from './assets.js'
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
  boundaries.api.registerInjections(
    () => discoverPlugins({ root, plugins: resources?.plugins ?? new Map(), templates: new Map() }).services,
  )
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
      preloadImports(),
      {
        name: 'go-ssr-injections',
        enforce: 'post',
        transform(code, id) {
          if (!code.includes('$injections') || !/\.(?:vue|[cm]?[jt]s)$/.test(id) || id.includes('/node_modules/'))
            return
          const output = new MagicString(code)
          const { program } = babelParse(code, { sourceType: 'module', plugins: ['typescript'] })
          walkIdentifiers(program, (node, parent) => {
            if (node.name !== '$injections') return
            const shorthand = parent?.type === 'ObjectProperty' && parent.shorthand
            output.overwrite(node.start!, node.end!, shorthand ? '$injections: __goInjections()' : '__goInjections()')
          })
          if (!output.hasChanged()) return
          output.prepend("import { getInjections as __goInjections } from '@go-ssr/platform-vue'\n")
          return { code: output.toString(), map: output.generateMap({ hires: true }) }
        },
      },
      {
        name: 'go-ssr-page-layout',
        enforce: 'post',
        transform(code, id) {
          const layout = layouts.get(id)
          if (!layout) return
          // The page imports its layout before Vue Router renders it, so the
          // route manifest includes its chunks and styles without a second fetch.
          const output = new MagicString(code)
          const statement = babelParse(code, { sourceType: 'module', plugins: ['typescript'] }).program.body.find(
            node => node.type === 'ExportDefaultDeclaration',
          )
          if (statement?.type !== 'ExportDefaultDeclaration') return
          output.prepend(
            `import __goLayout from ${JSON.stringify(layout)}\nimport { bindLayout as __goBindLayout } from '@go-ssr/platform-vue'\n`,
          )
          output.appendLeft(statement.declaration.start!, '__goBindLayout(')
          output.appendLeft(statement.declaration.end!, ', __goLayout)')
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
              const name = meta?.layout ?? 'default'
              if (typeof name !== 'string') continue
              const source = pages.layouts.get(name)
              if (!source) continue
              const file = pages.components[component].filename
              layouts.set(
                normalizePath(resolve(realpathSync(root), file)),
                normalizePath(resolve(realpathSync(root), source)),
              )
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
    optimizeDeps: {
      include: [
        'vue',
        'pinia',
        'vue-router',
        'vue-router/experimental',
        'vue-router/experimental/pinia-colada',
        '@pinia/colada',
      ],
    },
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
