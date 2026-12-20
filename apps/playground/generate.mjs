import { readFileSync, writeFileSync } from 'node:fs'
import { compile } from '@vue-go/compiler-vue'

function template(filename, bindings) {
  const source = readFileSync(new URL(filename, import.meta.url), 'utf8')
  return { filename, source, bindings }
}

// The schema is the boundary between native setup and template compilation.
// Only the values declared here are available to server template expressions.
const go = compile({
  packageName: 'native',
  records: {
    ReadingList: { books: '[]Book' },
    Book: { id: 'string', title: 'string', author: 'optionalString', read: 'bool' },
  },
  components: {
    App: template('src/App.vue', { props: '*ReadingList', unreadOnly: 'bool', books: '[]Book' }),
    BookRow: template('src/BookRow.vue', { book: '*Book' }),
  },
})

const output = new URL('native/templates_gen.go', import.meta.url)
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== go) throw new Error('Stale Go templates. Run npm run generate')
} else {
  writeFileSync(output, go)
}
