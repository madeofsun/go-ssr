import { readFileSync } from 'node:fs'
import { compileFiles, runGenerator, writeGenerated } from '@vue-go/compiler-vue'

function source(filename) {
  return readFileSync(new URL('../' + filename, import.meta.url), 'utf8')
}

function component(filename) {
  return { filename, source: source(filename) }
}

runGenerator(() => {
  const files = compileFiles({
    packageName: 'vueApp',
    importPath: 'vue-go-ssr/apps/playground/dist-go',
    modules: { 'src/reading.go.ts': source('src/reading.go.ts') },
    components: {
      App: { ...component('src/App.go.vue'), exported: true },
      ReadingCard: component('src/ReadingCard.go.vue'),
      BookRow: component('src/BookRow.go.vue'),
    },
  })
  writeGenerated(new URL('../dist-go/', import.meta.url), files, { check: process.argv.includes('--check') })
})
