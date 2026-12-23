import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { stateScripts } from '@go-ssr/platform/server'
import { benchmark, env } from './http.mjs'
import { publicState, render, renderPage } from '../../samples/playground/dist/server/entry-server.js'
import { cases } from '../cases.mjs'

const binary = './dist/rps'
const reading = publicState(cases.find(c => c.name === 'reading').state)
const large = {
  books: Array.from({ length: 1000 }, (_, i) => ({
    ...reading.books[i % reading.books.length],
    id: String(i),
  })),
}

// Both servers get identical preloaded data and a pre-serialized hydration payload.
// Only the SSR fragment is variable and must be rendered on every request.
const template = readFileSync('samples/playground/dist/client/index.html', 'utf8')
const [before, mount, tail] = template.split(/<!--app-(?:state|html)-->/)
const pages = Object.fromEntries(
  await Promise.all(
    [reading, large].map(async state => {
      const { stores } = await renderPage(state)
      const head = before + stateScripts(stores, state) + mount
      return ['/' + state.books.length, { state, head, tail }]
    }),
  ),
)

const node = createServer(async (req, res) => {
  const page = pages[req.url]
  if (!page) return res.writeHead(404).end()
  const html = await render(page.state)
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(page.head + html + page.tail)
})

const go = spawn(binary, [], { env, stdio: ['pipe', 'pipe', 'inherit'] })
const output = createInterface({ input: go.stdout })
try {
  const ready = once(output, 'line')
  await once(go, 'spawn')
  go.stdin.end(JSON.stringify(pages))
  const [port] = await Promise.race([
    ready,
    once(go, 'exit').then(() => {
      throw new Error('Go server exited before listening')
    }),
  ])
  node.listen(0, '127.0.0.1')
  await once(node, 'listening')
  const servers = { Node: node.address().port, Go: Number(port) }
  await benchmark(
    servers,
    Object.entries(pages).map(([path, page]) => ({
      path,
      label: `${page.state.books.length} books`,
    })),
  )
} finally {
  node.close()
  go.kill()
}
