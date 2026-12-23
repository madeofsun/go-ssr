import { readFileSync } from 'node:fs'
import { compileFiles, runGenerator, writeGenerated } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'

const root = new URL('../', import.meta.url)
const read = filename => readFileSync(new URL(filename, root), 'utf8')

const component = filename => {
  return { filename, source: read(filename) }
}

const check = process.argv.includes('--check')
const pages = await scanPages({ root, check })

const generate = () => {
  const files = compileFiles({
    packageName: 'vueApp',
    importPath: 'vue-go-ssr/apps/dashboard/dist-go',
    pages,
    modules: {
      'src/stores/portfolio.go.ts': read('src/stores/portfolio.go.ts'),
      'src/core/portfolio.go.ts': read('src/core/portfolio.go.ts'),
    },
    components: {
      App: { ...component('src/App.go.vue'), exported: true },
      AssetLedger: component('src/components/AssetLedger.go.vue'),
      AssetRows: component('src/components/AssetRows.go.vue'),
      Comparison: component('src/components/Comparison.go.vue'),
      WeeklyNote: component('src/components/WeeklyNote.go.vue'),
      WeeklyContext: component('src/components/WeeklyContext.go.vue'),
      ScenarioNote: component('src/components/ScenarioNote.go.vue'),
    },
  })
  writeGenerated(new URL('dist-go/', root), files, { check })
}

if (!process.argv.includes('--types')) runGenerator(generate)
