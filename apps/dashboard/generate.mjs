import { readFileSync, writeFileSync } from 'node:fs'
import { compile } from '@vue-go/compiler-vue'
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const filename = 'src/Dashboard.go.vue'
const go = compile({
  packageName: 'native',
  modules: { 'src/portfolio.go.ts': read('src/portfolio.go.ts') },
  components: { Dashboard: { filename, source: read(filename) } },
})
const file = 'native/dashboard_gen.go'
if (process.argv.includes('--check')) {
  if (go !== read(file)) throw new Error('Stale dashboard Go source')
} else writeFileSync(new URL(file, import.meta.url), go)
