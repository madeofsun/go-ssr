import type { CompilerIntegration, RouteImportMode } from '@go-ssr/compiler-vue'
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { vueGo } from './vite.js'
import { moduleResources, orderModules, type ModuleRegistration } from './modules.js'

export { defineModule } from './modules.js'
export type { ModuleContext, ModuleRegistration, ProjectResource, ProjectResources } from './modules.js'

export type Template = {
  filename: string
  contents: string | (() => string | Promise<string>)
}

export type ProjectContext = { addTypeTemplate(template: Template): string }

export type TemplateContext = ProjectContext & { addTemplate(template: Template): string }

export type Project = {
  root: URL
  importPath?: string
  runtimeModule?: string
  sharedSources?: string[]
  components?: Record<string, string>
  importMode?: RouteImportMode
  vite?: Omit<Parameters<typeof vueGo>[0], 'root' | 'resources' | 'integrations' | 'importMode'>
  integrations?: readonly CompilerIntegration[]
  modules?: readonly ModuleRegistration[]
  watch?: string[]
  setup?(ctx: ProjectContext): void | Promise<void>
}

export const defineProject = (project: Project): Project => project

const generated = '.go-ssr'
const sourceDirectory = `${generated}/templates`
const typeDirectory = `${generated}/types`
const typeEntry = `${generated}/types.d.ts`

type TemplateRegistration = {
  contents: Template['contents']
  owner: string
}

export const resolveProject = async (project: Project) => {
  if (project.root.protocol !== 'file:' || !project.root.pathname.endsWith('/')) {
    throw new Error('The project root must be a file URL ending in /')
  }

  const modules = orderModules(project.modules ?? [])
  const resources = moduleResources(project.root, project.integrations)
  const registrations = new Map<string, TemplateRegistration>()
  const register = ({ filename, contents }: Template, declaration: boolean, owner: string) => {
    if (!/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/.test(filename) || declaration !== filename.endsWith('.d.ts')) {
      throw new Error(`Invalid ${declaration ? 'type template' : 'template'} filename: ${filename}`)
    }

    const output = `${declaration ? typeDirectory : sourceDirectory}/${filename}`
    const key = output.toLowerCase()
    for (const [previous, registration] of registrations) {
      const existing = previous.toLowerCase()
      if (key === existing || key.startsWith(existing + '/') || existing.startsWith(key + '/')) {
        throw new Error(`Conflicting templates ${previous} (${registration.owner}) and ${output} (${owner})`)
      }
    }
    registrations.set(output, { contents, owner })
    return output
  }

  const context = (owner: string): TemplateContext => ({
    addTemplate: template => register(template, false, owner),
    addTypeTemplate: template => register(template, true, owner),
  })
  await project.setup?.({ addTypeTemplate: context('project').addTypeTemplate })
  for (const module of modules) await module.setup(resources.context(module.name, context(module.name)))

  const templates = new Map<string, string>()
  const references: string[] = []
  for (const [filename, { contents }] of registrations) {
    templates.set(filename, typeof contents === 'string' ? contents : await contents())
    if (filename.startsWith(typeDirectory + '/')) {
      references.push(`/// <reference path="./${posix.relative(generated, filename)}" />`)
    }
  }
  if (references.length) templates.set(typeEntry, references.join('\n') + '\n')

  return { ...project, templates, ...resources.collect() }
}

export type ResolvedProject = Awaited<ReturnType<typeof resolveProject>>

export const writeProjectTemplates = ({ root, templates }: ResolvedProject, { check = false } = {}) => {
  const directory = fileURLToPath(root)
  const existing = new Map<string, string>()
  const directories: string[] = []
  const scan = (filename: string) => {
    const path = join(directory, filename)
    const entry = lstatSync(path, { throwIfNoEntry: false })
    if (!entry) return
    if (entry.isFile() && filename !== sourceDirectory && filename !== typeDirectory) {
      existing.set(filename, readFileSync(path, 'utf8'))
      return
    }
    if (!entry.isDirectory() || filename === typeEntry) {
      throw new Error(`Unexpected entry in generated templates: ${filename}`)
    }

    for (const child of readdirSync(path).sort()) scan(`${filename}/${child}`)
    directories.push(path)
  }

  const base = lstatSync(join(directory, generated), { throwIfNoEntry: false })
  if (base && !base.isDirectory()) throw new Error(`Expected ${generated} to be a directory`)
  for (const path of [sourceDirectory, typeDirectory, typeEntry]) scan(path)

  const changed: string[] = []
  for (const [filename, contents] of templates) {
    if (existing.get(filename) !== contents) changed.push(filename)
    existing.delete(filename)
  }

  if (check) {
    const stale = [...changed, ...existing.keys()]
    if (stale.length) throw new Error(`Stale project templates: ${stale.join(', ')}`)
    return
  }

  for (const filename of existing.keys()) unlinkSync(join(directory, filename))
  for (const path of directories) {
    if (!readdirSync(path).length) rmdirSync(path)
  }
  for (const filename of changed) {
    const path = join(directory, filename)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, templates.get(filename)!)
  }
}
