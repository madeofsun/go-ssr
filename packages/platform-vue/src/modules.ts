import type { CompilerIntegration } from '@go-ssr/compiler-vue'
import { relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergeConfig, type PluginOption, type UserConfig } from 'vite'
import type { TemplateContext } from './project.js'

export type ProjectResource = {
  filename: string
  source: string | URL
}

export type ProjectResources = {
  pages: Map<string, string>
  layouts: Map<string, string>
  middleware: Map<string, string>
  plugins: Map<string, string>
}

export type ModuleContext = TemplateContext & {
  addPage(resource: ProjectResource): string
  addLayout(resource: ProjectResource): string
  addMiddleware(resource: ProjectResource): string
  addPlugin(resource: ProjectResource): string
  addCompilerIntegration(integration: CompilerIntegration): void
  addCSS(source: string | URL): void
  addVitePlugin(plugin: PluginOption): void
  extendViteConfig(config: UserConfig): void
}

type ModuleDefinition<Options extends object> = {
  name: string
  dependsOn?: readonly string[]
  optionalDependencies?: readonly string[]
  setup(options: Readonly<Options>, ctx: ModuleContext): void | Promise<void>
}

export type ModuleRegistration = {
  name: string
  dependsOn?: readonly string[]
  optionalDependencies?: readonly string[]
  setup(ctx: ModuleContext): void | Promise<void>
}

export function defineModule<Options extends object>(
  definition: ModuleDefinition<Options> & { defaults: Options },
): (options?: Partial<Options>) => ModuleRegistration
export function defineModule<Options extends object>(
  definition: ModuleDefinition<Options>,
): (...args: {} extends Options ? [options?: Options] : [options: Options]) => ModuleRegistration
export function defineModule<Options extends object>({
  setup,
  defaults,
  ...definition
}: ModuleDefinition<Options> & { defaults?: Options }) {
  return (options?: Partial<Options>): ModuleRegistration => ({
    ...definition,
    setup: ctx => setup({ ...defaults, ...options } as Options, ctx),
  })
}

export const orderModules = (extensions: readonly ModuleRegistration[]) => {
  const modules = new Map<string, ModuleRegistration>()
  for (const extension of extensions) {
    if (!extension.name.trim()) throw new Error('Expected a build module name')
    if (modules.has(extension.name)) throw new Error(`Duplicate build module ${extension.name}`)
    modules.set(extension.name, extension)
  }

  const ordered: ModuleRegistration[] = []
  const resolved = new Set<string>()
  const visiting: string[] = []
  const visit = (extension: ModuleRegistration) => {
    const { name, dependsOn = [], optionalDependencies = [] } = extension
    if (resolved.has(name)) return
    const cycle = visiting.indexOf(name)
    if (cycle !== -1) throw new Error(`Build module dependency cycle: ${[...visiting.slice(cycle), name].join(' -> ')}`)

    visiting.push(name)
    for (const requirement of dependsOn) {
      const dependency = modules.get(requirement)
      if (!dependency) throw new Error(`Build module ${name} requires missing module ${requirement}`)
      visit(dependency)
    }
    for (const optional of optionalDependencies) {
      const dependency = modules.get(optional)
      if (dependency) visit(dependency)
    }
    visiting.pop()

    resolved.add(name)
    ordered.push(extension)
  }
  for (const extension of extensions) visit(extension)
  return ordered
}

type ResourceRegistration = {
  filename: string
  source: string
  owner: string
}

const extensions = {
  pages: /\.go\.vue$/,
  layouts: /\.go\.vue$/,
  middleware: /\.go\.ts$/,
  plugins: /\.(go|ts)$/,
}

const resourceFiles = (registrations: ReadonlyMap<string, ResourceRegistration>) =>
  new Map([...registrations.values()].map(({ filename, source }) => [filename, source]))

export const moduleResources = (root: URL, configured: readonly CompilerIntegration[] = []) => {
  const integrations = [...configured]
  const directory = fileURLToPath(root)
  const registrations = {
    pages: new Map<string, ResourceRegistration>(),
    layouts: new Map<string, ResourceRegistration>(),
    middleware: new Map<string, ResourceRegistration>(),
    plugins: new Map<string, ResourceRegistration>(),
  }
  const css = new Set<string>()
  let viteConfig: UserConfig = {}

  const register = (kind: keyof ProjectResources, { filename, source }: ProjectResource, owner: string) => {
    if (
      !extensions[kind].test(filename) ||
      filename.split('/').some(part => !/^[\w()[\]+-][\w.()[\]+-]*$/.test(part))
    ) {
      throw new Error(`Invalid ${kind} filename ${filename} in build module ${owner}`)
    }

    const files = registrations[kind]
    const key = filename.toLowerCase()
    const path = resolve(directory, source instanceof URL ? fileURLToPath(source) : source)
    const local = relative(directory, path).split(sep).join('/')
    const previous = files.get(key)
    if (previous) {
      throw new Error(
        `Conflicting ${kind} resource ${filename}: ${previous.source} (${previous.owner}) and ${local} (${owner})`,
      )
    }
    files.set(key, { filename, source: local, owner })
    return filename
  }

  const extendViteConfig = (config: UserConfig) => {
    viteConfig = mergeConfig(viteConfig, config)
  }
  return {
    context(owner: string, templates: TemplateContext): ModuleContext {
      return {
        ...templates,
        addPage: resource => register('pages', resource, owner),
        addLayout: resource => register('layouts', resource, owner),
        addMiddleware: resource => register('middleware', resource, owner),
        addPlugin: resource => register('plugins', resource, owner),
        addCompilerIntegration(integration) {
          integrations.push(integration)
        },
        addCSS(source) {
          if (source instanceof URL) {
            css.add(fileURLToPath(source))
          } else if (source.startsWith('.')) {
            css.add(resolve(directory, source))
          } else {
            css.add(source)
          }
        },
        addVitePlugin: plugin => extendViteConfig({ plugins: [plugin] }),
        extendViteConfig,
      }
    },
    collect() {
      return {
        pages: resourceFiles(registrations.pages),
        layouts: resourceFiles(registrations.layouts),
        middleware: resourceFiles(registrations.middleware),
        plugins: resourceFiles(registrations.plugins),
        integrations,
        css: [...css],
        viteConfig,
      }
    },
  }
}
