import { readFileSync } from 'node:fs'
import { compileFiles, runGenerator, writeGenerated } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'

type Inputs = {
  root: URL
  importPath: string
  modules: string[]
  components: Record<string, string>
}

export const generate = async ({ root, importPath, modules, components }: Inputs) => {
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
      importPath,
      pages,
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
