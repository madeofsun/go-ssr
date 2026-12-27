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
import { vueGoBoundaries, vueGoDev, type CompilerIntegration } from '@go-ssr/compiler-vue'
import { routing } from '@go-ssr/compiler-vue/routing'
import { licenseNotices } from './notices.js'
import { embeddedAssets } from './assets.js'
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
  platformDir = 'platform',
  clientEntry = `/${platformDir}/entry-client.ts`,
}: Options): UserConfig => {
  const boundaries = vueGoBoundaries({ root, integrations })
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
      VueRouter(routing(root, boundaries.api.registerPages, resources)),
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
    integrations: project.integrations,
    resources: { pages, layouts, middleware, plugins },
  })
  if (css.length) {
    const entry = normalizePath(resolve(realpathSync(root), clientEntry.replace(/^\//, '')))
    config.plugins?.push(moduleStyles(entry, css))
  }
  return { ...mergeConfig(config, viteConfig), root: config.root }
}
