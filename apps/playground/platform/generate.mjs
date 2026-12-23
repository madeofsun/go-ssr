import { readFileSync } from 'node:fs'
import { compileFiles, runGenerator, writeGenerated } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'

const root = new URL('../', import.meta.url)
const read = filename => readFileSync(new URL(filename, root), 'utf8')

const component = filename => {
  return { filename, source: read(filename) }
}

const check = process.argv.includes('--check')
const development = process.argv[2] === '--dev'
const pages = await scanPages({ root, check: check || development })

const generate = () => {
  // Only a changed route table needs Vite to rescan its virtual routes module.
  if (development) process.stdout.write(JSON.stringify(pages.routes))

  const files = compileFiles({
    development,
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
  writeGenerated(development ? process.argv[3] : new URL('dist-go/', root), files, { check })
}

if (!process.argv.includes('--types')) runGenerator(generate)
