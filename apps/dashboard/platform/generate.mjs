import { readFileSync } from 'node:fs'
import { compileFiles, runGenerator, writeGenerated } from '@vue-go/compiler-vue'

const root = new URL('../', import.meta.url)
const read = (file) => readFileSync(new URL(file, root), 'utf8')
function component(name) {
  const filename = 'src/' + name + '.go.vue'
  return { filename, source: read(filename) }
}
runGenerator(() => {
  const files = compileFiles({
    packageName: 'vueApp',
    importPath: 'vue-go-ssr/apps/dashboard/dist-go',
    modules: { 'src/portfolio.go.ts': read('src/portfolio.go.ts') },
    components: {
      Root: { ...component('Root'), exported: true },
      Dashboard: component('Dashboard'),
      AssetRows: component('AssetRows'),
      Comparison: component('Comparison'),
      WeeklyContext: component('WeeklyContext'),
      ScenarioNote: component('ScenarioNote'),
    },
  })
  writeGenerated(new URL('../dist-go/', import.meta.url), files, { check: process.argv.includes('--check') })
})
