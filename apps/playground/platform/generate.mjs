import { readFileSync } from 'node:fs'
import { compileFiles, runGenerator, writeGenerated } from '@vue-go/compiler-vue'
import { scanPages } from '@vue-go/compiler-vue/routing'

const root = new URL('../', import.meta.url)
const read = (filename) => readFileSync(new URL(filename, root), 'utf8')

function component(filename) {
  return { filename, source: read(filename) }
}

const check = process.argv.includes('--check')
const pages = await scanPages({ root, check })
if (!process.argv.includes('--types')) runGenerator(generate)

function generate() {
  const files = compileFiles({
    packageName: 'vueApp',
    importPath: 'vue-go-ssr/apps/playground/dist-go',
    pages,
    modules: {
      'src/stores/counter.go.ts': read('src/stores/counter.go.ts'),
      'src/core/reading.go.ts': read('src/core/reading.go.ts'),
      'src/utils/format.go.ts': read('src/utils/format.go.ts'),
    },
    components: {
      App: { ...component('src/App.go.vue'), exported: true },
      ReadingCard: component('src/components/ReadingCard.go.vue'),
      BookRow: component('src/components/BookRow.go.vue'),
      Counter: component('src/components/Counter.go.vue'),
    },
  })
  writeGenerated(new URL('dist-go/', root), files, { check })
}
