import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compile, runGenerator } from '@vue-go/compiler-vue'

const root = new URL('../', import.meta.url)
const read = (file) => readFileSync(new URL(file, root), 'utf8')
function component(name) {
  const filename = 'src/' + name + '.go.vue'
  return { filename, source: read(filename) }
}
runGenerator(() => {
  const go = compile({
    packageName: 'renderer',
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
  const output = new URL('../dist-go/dashboard_gen.go', import.meta.url)
  if (process.argv.includes('--check')) {
    if (go !== readFileSync(output, 'utf8')) throw new Error('Stale dashboard Go source')
  } else {
    mkdirSync(new URL('.', output), { recursive: true })
    writeFileSync(output, go)
  }
})
