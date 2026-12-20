import { readFileSync, writeFileSync } from 'node:fs'
import { compile } from '@vue-go/compiler-vue'

function source(filename) {
  return readFileSync(new URL(filename, import.meta.url), 'utf8')
}

function component(filename) {
  return { filename, source: source(filename) }
}

const go = compile({
  packageName: 'native',
  modules: { 'src/reading.ts': source('src/reading.ts') },
  components: {
    App: component('src/App.vue'),
    ReadingCard: component('src/ReadingCard.vue'),
    BookRow: component('src/BookRow.vue'),
  },
})

const output = new URL('native/templates_gen.go', import.meta.url)
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== go) throw new Error('Stale Go source. Run npm run generate')
} else {
  writeFileSync(output, go)
}
