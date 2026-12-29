import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix, relative, sep } from 'node:path'
import { compileFiles, runGenerator, writeGenerated } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'
import { discoverPlugins, vueRegistrations, nativeRegistrations } from './plugin-files.js'
import { writeApplicationTypes } from './application-types.js'
import { resolveProject, writeProjectTemplates, type Project, type ResolvedProject } from './project.js'

type GenerateOptions = {
  check?: boolean
  development?: boolean
  typesOnly?: boolean
  output?: URL | string
}

const outputDir = '.go-ssr/go'

// A go.work file can contain multiple main modules. Ask Go for the one
// containing this application even before .go-ssr/go has been generated.
const outputPath = (root: URL) => {
  const module = JSON.parse(
    execFileSync('go', ['list', '-m', '-json'], {
      cwd: root,
      env: { ...process.env, GOWORK: 'off' },
      encoding: 'utf8',
    }),
  )
  if (!module.Dir || !module.Path) throw new Error(`No go.mod found for ${root}`)
  return posix.join(module.Path, ...relative(module.Dir, realpathSync(root)).split(sep), outputDir)
}

const scanProjectPages = async (resources: ResolvedProject, check: boolean) => {
  const { root } = resources
  if (!check) return scanPages({ root, resources })

  // Vue Router writes declarations itself. Keep check mode read-only in the project.
  const file = new URL('.go-ssr/typed-router.d.ts', root)
  const scratch = mkdtempSync(join(tmpdir(), 'go-ssr-router-'))
  try {
    const dts = join(scratch, 'typed-router.d.ts')
    const pages = await scanPages({ root, resources, dts })
    if (!existsSync(file) || readFileSync(file, 'utf8') !== readFileSync(dts, 'utf8')) {
      throw new Error('Stale declaration: .go-ssr/typed-router.d.ts')
    }
    return pages
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

export const generate = async (
  project: Project,
  {
    check = process.argv.includes('--check'),
    development = process.argv[2] === '--dev',
    typesOnly = process.argv.includes('--types'),
    output = development ? process.argv[3] : undefined,
  }: GenerateOptions = {},
) => {
  const resolved = await resolveProject(project)
  const { root, importPath, runtimeModule, sharedSources = [], components, templates } = resolved
  const plugins = discoverPlugins(resolved)
  const errorPage = existsSync(new URL('src/Error.go.vue', root))
  if (errorPage && components?.Error) throw new Error('Error is reserved for src/Error.go.vue')
  for (const target of ['client', 'server']) {
    const registry = `.go-ssr/templates/registrations.${target}.ts`
    if (templates.has(registry)) throw new Error(`Reserved template: ${registry}`)
    templates.set(registry, vueRegistrations(plugins, resolved, errorPage, target === 'server'))
  }
  writeProjectTemplates(resolved, { check })

  const pages = await scanProjectPages(resolved, check)
  writeApplicationTypes(root, pages, plugins, check)
  if (typesOnly) return resolved

  const read = (filename: string) => templates.get(filename) ?? readFileSync(new URL(filename, root), 'utf8')
  const pluginSources = new Set(plugins.browser.values())
  const shared = [
    ...sharedSources,
    ...[...templates.keys()].filter(file => file.endsWith('.go.ts') && !pluginSources.has(file)),
  ]
  runGenerator(() => {
    // Only a changed route table needs Vite to rescan its virtual routes module.
    if (development) process.stdout.write(JSON.stringify(pages.routes))

    const files = compileFiles({
      development,
      packageName: 'vueApp',
      importPath: importPath ?? outputPath(root),
      runtimeModule,
      root,
      integrations: resolved.integrations,
      pages,
      services: plugins.services,
      readComponent: read,
      modules: Object.fromEntries(shared.map(file => [file, read(file)])),
      components: Object.fromEntries(
        Object.entries({
          App: 'src/App.go.vue',
          ...components,
          ...(errorPage ? { Error: 'src/Error.go.vue' } : {}),
        }).map(([name, filename]) => [
          name,
          { filename, source: read(filename), exported: name === 'App' || (errorPage && name === 'Error') },
        ]),
      ),
    })
    if (files.has('plugins.go')) throw new Error('Reserved generated filename: plugins.go')
    files.set('plugins.go', nativeRegistrations(resolved, plugins, errorPage))
    writeGenerated(output ?? new URL(outputDir + '/', root), files, { check })
  })
  return resolved
}
