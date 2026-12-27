import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { posix, relative, sep } from 'node:path'
import { compileFiles, runGenerator, writeGenerated } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'
import { writeApplicationTypes } from './application-types.js'
import { resolveProject, writeProjectTemplates, type Project } from './project.js'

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
  const { root, importPath, runtimeModule, modules = [], components, templates } = resolved
  writeProjectTemplates(resolved, { check })

  const pages = await scanPages({ root, check: check || development })
  if (!check) writeApplicationTypes(root, pages)
  if (typesOnly) return

  const read = (filename: string) => templates.get(filename) ?? readFileSync(new URL(filename, root), 'utf8')
  const shared = [...modules, ...[...templates.keys()].filter(file => file.endsWith('.go.ts'))]
  runGenerator(() => {
    // Only a changed route table needs Vite to rescan its virtual routes module.
    if (development) process.stdout.write(JSON.stringify(pages.routes))

    const files = compileFiles({
      development,
      packageName: 'vueApp',
      importPath: importPath ?? outputPath(root),
      runtimeModule,
      pages,
      readComponent: read,
      modules: Object.fromEntries(shared.map(file => [file, read(file)])),
      components: Object.fromEntries(
        Object.entries({ App: 'src/App.go.vue', ...components }).map(([name, filename]) => [
          name,
          { filename, source: read(filename), exported: name === 'App' },
        ]),
      ),
    })
    writeGenerated(output ?? new URL(outputDir + '/', root), files, { check })
  })
}
