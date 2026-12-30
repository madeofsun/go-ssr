import { execFileSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { pluginServicesForFiles, sharedPlugin, type ServiceType } from '@go-ssr/compiler-vue'
import type { ResolvedProject } from './project.js'

export const discoverPlugins = ({
  root,
  plugins,
  templates,
}: Pick<ResolvedProject, 'root' | 'plugins' | 'templates'>) => {
  const sources = new Map(plugins)
  for (const path of globSync('src/plugins/*.{go,ts}', { cwd: root }).sort()) {
    if (path.endsWith('.d.ts') || path.endsWith('_test.go')) continue
    const name = posix.basename(path)
    if (sources.has(name)) throw new Error(`Conflicting plugin files ${path} and ${sources.get(name)}`)
    sources.set(name, path)
  }

  const browser = new Map<string, string>()
  const shared = new Map<string, string>()
  const paired = new Map<string, string>()
  const pluginSources = new Map<string, string>()
  const services = new Map<string, ServiceType>()
  const providers = new Map<string, string>()
  for (const [name, file] of sources) {
    if (name.endsWith('.go')) {
      const stem = name.slice(0, -3)
      if (!sources.has(stem + '.ts')) throw new Error(`Missing TypeScript plugin for ${file}`)
      paired.set(name, file)
      continue
    }
    if (!name.endsWith('.ts')) throw new Error(`Expected a TypeScript plugin: ${file}`)
    browser.set(name, file)
    if (name.endsWith('.client.ts')) continue
    const source = templates.get(file) ?? readFileSync(new URL(file, root), 'utf8')
    if (name.endsWith('.go.ts')) {
      shared.set(name, sharedPlugin(name, source))
    } else if (!sources.has(name.slice(0, -3) + '.go')) {
      throw new Error(`Missing Go plugin for ${file}. Use .client.ts for a browser-only plugin.`)
    }
    pluginSources.set(file, source)
  }

  for (const [file, provided] of pluginServicesForFiles(pluginSources, root, templates)) {
    for (const [key, type] of provided) {
      if (providers.has(key)) throw new Error(`Duplicate plugin service ${key} in ${providers.get(key)} and ${file}`)
      providers.set(key, file)
      services.set(key, type)
    }
  }
  return { browser, shared, paired, services, providers }
}

export type PluginFiles = ReturnType<typeof discoverPlugins>

export const vueRegistrations = (
  plugins: PluginFiles,
  project: ResolvedProject,
  errorPage: boolean,
  server: boolean,
) => {
  const imports: string[] = []
  if (errorPage) imports.push("export { default as errorPage } from '../../src/Error.go.vue'")
  const registry = (files: Map<string, string>) => {
    const fields: string[] = []
    for (const [name, file] of files) {
      const local = 'entry' + imports.length
      imports.push(`import ${local} from ${JSON.stringify('../../' + file.replace(/\.ts$/, ''))}`)
      fields.push(`${JSON.stringify(name)}: ${local}`)
    }
    return '{' + fields.join(', ') + '}'
  }
  const globals = new Map([...project.middleware].filter(([name]) => name.endsWith('.global.go.ts')))
  const pluginsCode = registry(
    server ? new Map([...plugins.browser].filter(([name]) => !name.endsWith('.client.ts'))) : plugins.browser,
  )
  const middlewareCode = registry(globals)
  return [...imports, `export const plugins = ${pluginsCode}`, `export const middleware = ${middlewareCode}`, ''].join(
    '\n',
  )
}

export const nativeRegistrations = (
  { root, runtimeModule }: ResolvedProject,
  { shared, paired }: PluginFiles,
  errorPage: boolean,
) => {
  const imports = new Map<string, string>([
    [(runtimeModule ?? 'github.com/madeofsun/go-ssr') + '/packages/platform-vue/go', 'platform'],
  ])
  const entries = [...shared.values()]

  const assignments: string[] = []
  for (const [name, source] of paired) {
    const pkg = execFileSync('go', ['list', '-f', '{{.ImportPath}}', '.'], {
      cwd: new URL('./', new URL(source, root)),
      encoding: 'utf8',
    }).trim()
    const alias = imports.get(pkg) ?? 'plugins' + imports.size
    imports.set(pkg, alias)
    const field = posix
      .basename(name, '.go')
      .replace(/(^|[-_]+)([a-zA-Z0-9])/g, (_, prefix, letter) => letter.toUpperCase())
    if (!/^[a-zA-Z0-9]+$/.test(field)) throw new Error(`Invalid plugin filename ${name}`)
    assignments.push(`plugins[${entries.length}].Filename = ${JSON.stringify(name)}`)
    entries.push(`${alias}.Plugin${field}`)
  }
  if (errorPage) imports.set((runtimeModule ?? 'github.com/madeofsun/go-ssr') + '/packages/runtime/go/ssr', 'ssr')
  if (errorPage) {
    imports.set((runtimeModule ?? 'github.com/madeofsun/go-ssr') + '/packages/runtime/go/apperror', 'apperror')
    imports.set('encoding/json', 'json')
  }
  const fallback = errorPage
    ? `
func ErrorPage(out *ssr.Buffer, problem apperror.Error) {
  // The page may omit optional fields such as statusText.
  var props ErrorProps
  raw,err:=json.Marshal(problem)
  if err!=nil {out.Fail(err);return}
  if err=json.Unmarshal(raw,&props);err!=nil {out.Fail(err);return}
  RenderError(out, &props)
}
`
    : ''
  const source = `// Code generated by @go-ssr/compiler-vue. DO NOT EDIT.

package vueApp

import (
${[...imports].map(([pkg, alias]) => alias + ' ' + JSON.stringify(pkg)).join('\n')}
)

func Plugins() []platform.Plugin {
plugins := []platform.Plugin{${entries.join(',\n')}}
${assignments.join('\n')}
return plugins
}
${fallback}`
  return execFileSync('gofmt', [], { input: source, encoding: 'utf8' })
}
