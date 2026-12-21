import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { compile, runGenerator } from '@vue-go/compiler-vue'

function source(filename) {
  return readFileSync(new URL('../' + filename, import.meta.url), 'utf8')
}

function component(filename) {
  return { filename, source: source(filename) }
}

runGenerator(() => {
  const go = compile({
    packageName: 'renderer',
    modules: { 'src/reading.go.ts': source('src/reading.go.ts') },
    components: {
      App: { ...component('src/App.go.vue'), exported: true },
      ReadingCard: component('src/ReadingCard.go.vue'),
      BookRow: component('src/BookRow.go.vue'),
    },
  })

  const output = new URL('../dist-go/templates_gen.go', import.meta.url)
  if (process.argv.includes('--check')) {
    if (readFileSync(output, 'utf8') !== go) throw new Error('Stale Go source. Run npm run generate')
  } else {
    mkdirSync(new URL('.', output), { recursive: true })
    writeFileSync(output, go)
  }
})
