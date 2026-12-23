import { publicState, render } from '../samples/playground/dist/server/entry-server.js'
import { cases } from './cases.mjs'

const reading = publicState(cases.find(c => c.name === 'reading').state)
const large = {
  books: Array.from({ length: 1000 }, (_, i) => ({
    ...reading.books[i % reading.books.length],
    id: String(i),
  })),
}

console.log('Vue SSR', process.version, '(production)')

for (const state of [{ books: [] }, reading, large]) {
  const batch = state.books.length > 10 ? 5 : 100
  for (let i = 0; i < batch * 5; i++) await render(state)
  let html
  let count = 0
  const start = performance.now()
  do {
    for (let i = 0; i < batch; i++) html = await render(state)
    count += batch
  } while (performance.now() - start < 1000)
  const ns = Math.round(((performance.now() - start) * 1e6) / count)
  console.log(`${state.books.length} books: ${ns} ns/op (${Buffer.byteLength(html)} bytes)`)
}
