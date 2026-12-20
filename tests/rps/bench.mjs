import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { availableParallelism, cpus } from 'node:os'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { publicState, render } from '../../apps/playground/dist/server/entry-server.js'
import { cases } from '../cases.mjs'

const run = promisify(execFile)
const binary = './dist/rps'
const env = { ...process.env, GOMAXPROCS: '4' }
const rounds = 3
const duration = '3s'
const reading = publicState(cases.find(c => c.name === 'reading').state)
const large = {
  books: Array.from({ length: 1000 }, (_, i) => ({
    ...reading.books[i % reading.books.length], id: String(i),
  })),
}

// Both servers get identical preloaded data and a pre-serialized hydration payload.
// Only the SSR fragment is variable and must be rendered on every request.
const template = readFileSync('apps/playground/dist/client/index.html', 'utf8')
const [head, rest] = template.split('<!--app-html-->')
const pages = Object.fromEntries([reading, large].map(state => {
  const json = JSON.stringify(state).replaceAll('<', '\\u003c')
  const tail = rest.replace('<!--app-state-->', () => json)
  return ['/' + state.books.length, { state, head, tail }]
}))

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
    once(go, 'exit').then(() => { throw new Error('Go server exited before listening') }),
  ])
  node.listen(0, '127.0.0.1')
  await once(node, 'listening')
  const servers = { Node: node.address().port, Go: Number(port) }
  console.log(cpus()[0].model, availableParallelism(), 'logical CPUs, Node', process.version,
    (await run('go', ['version'])).stdout.trim(), 'GOMAXPROCS=4')
  console.log(`${rounds} rounds per case, 1s warmup + ${duration} measured, latency in ms`)

  const summary = []
  for (const [path, page] of Object.entries(pages)) {
    const books = page.state.books.length
    const bodies = await Promise.all(Object.values(servers).map(async port => {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'error' })
      assert.equal(res.status, 200)
      return Buffer.from(await res.arrayBuffer())
    }))
    assert.ok(bodies[0].equals(bodies[1]), `HTML differs for ${books} books`)
    const bytes = bodies[0].length
    console.log(`${books} books, identical ${bytes}-byte responses`)
    for (const c of [1, 16, 64]) {
      const samples = { Node: [], Go: [] }
      for (let round = 0; round < rounds; round++) {
        const order = Object.keys(servers)
        if (round % 2) order.reverse()
        for (const name of order) {
          const args = ['-port', servers[name], '-books', books, '-bytes', bytes, '-c', c, '-duration', duration]
          const { stdout } = await run(binary, args.map(String), { env })
          samples[name].push(JSON.parse(stdout))
        }
        console.log(`  c=${c} round ${round + 1}  Node ${Math.round(samples.Node[round].rps)}  Go ${Math.round(samples.Go[round].rps)} RPS`)
      }
      for (const [name, values] of Object.entries(samples)) {
        const median = key => values.map(v => v[key]).sort((a, b) => a - b)[Math.floor(rounds / 2)]
        summary.push({ books, c, server: name, RPS: Math.round(median('rps')),
          p50: median('p50').toFixed(3), p95: median('p95').toFixed(3), p99: median('p99').toFixed(3) })
      }
    }
  }
  console.table(summary)
} finally {
  node.close()
  go.kill()
}
