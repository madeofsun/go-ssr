import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { posix, relative, sep } from 'node:path'
import { compileFiles, runGenerator, writeGenerated } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'

type Inputs = {
  root: URL
  importPath?: string
  runtimeModule?: string
  modules?: string[]
  components?: Record<string, string>
}

// A go.work file can contain multiple main modules. Ask Go for the one
// containing this application even before dist-go has been generated.
const outputPath = (root: URL) => {
  const module = JSON.parse(
    execFileSync('go', ['list', '-m', '-json'], {
      cwd: root,
      env: { ...process.env, GOWORK: 'off' },
      encoding: 'utf8',
    }),
  )
  if (!module.Dir || !module.Path) throw new Error(`No go.mod found for ${root}`)
  return posix.join(module.Path, ...relative(module.Dir, realpathSync(root)).split(sep), 'dist-go')
}

export const generate = async ({ root, importPath, runtimeModule, modules = [], components }: Inputs) => {
  const check = process.argv.includes('--check')
  const development = process.argv[2] === '--dev'
  const pages = await scanPages({ root, check: check || development })
  if (process.argv.includes('--types')) return

  const read = (filename: string) => readFileSync(new URL(filename, root), 'utf8')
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
      modules: Object.fromEntries(modules.map(file => [file, read(file)])),
      components: Object.fromEntries(
        Object.entries({ App: 'src/App.go.vue', ...components }).map(([name, filename]) => [
          name,
          { filename, source: read(filename), exported: name === 'App' },
        ]),
      ),
    })
    writeGenerated(development ? process.argv[3] : new URL('dist-go/', root), files, { check })
  })
}
