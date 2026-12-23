import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { renderPage } from '../../samples/dashboard/dist/server/entry-server.js'
import { stateScripts } from '@go-ssr/platform/server'
import { benchmark, env } from './http.mjs'

const template = readFileSync('samples/dashboard/dist/client/index.html', 'utf8')
const [head, mount, tail] = template
  .replace('<!--teleport:#comparison-status-->', '')
  .split(/<!--app-(?:state|html)-->/)
const fixture = JSON.parse(readFileSync('samples/portfolio-service/dist/data.json', 'utf8')).state
const pages = [
  { path: '/', label: 'Overview' },
  { path: '/holdings', label: 'Holdings' },
  { path: '/watchlist', label: 'Watchlist' },
  { path: '/transactions', label: 'Transactions' },
]

const go = spawn('./dist/dashboard-rps', ['-addr', '127.0.0.1:0'], { env, stdio: ['ignore', 'pipe', 'inherit'] })
const output = createInterface({ input: go.stdout })
const node = createServer()
try {
  const [origin] = await Promise.race([
    once(output, 'line'),
    once(go, 'exit').then(() => {
      throw new Error('Go dashboard exited before listening')
    }),
  ])
  // Use the fixture in Go field order so the full documents can be compared byte for byte.
  const snapshots = new Map()
  for (const { path, label } of pages) {
    const response = await fetch(origin + path, { redirect: 'error' })
    assert.equal(response.status, 200)
    const {
      portfolio: { model },
    } = JSON.parse((await response.text()).match(/id="pinia-state">(.+?)<\/script>/)[1])
    assert.deepEqual(model, { ...fixture, page: label, trend: label === 'Overview' ? fixture.trend : null })

    snapshots.set(path, model)
  }

  node.on('request', async (req, res) => {
    const initial = snapshots.get(req.url)
    if (!initial) return res.writeHead(404).end()
    const state = { ...initial }
    const { html, stores } = await renderPage(state)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(head + stateScripts(stores) + mount + html + tail)
  })
  node.listen(0, '127.0.0.1')
  await once(node, 'listening')
  const servers = { Node: node.address().port, Go: Number(new URL(origin).port) }
  await benchmark(servers, pages, [1, 4, 16, 64])
} finally {
  node.close()
  go.kill()
}
