import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { renderPage } from '../../apps/dashboard/dist/server/entry-server.js'
import { benchmark, env } from './http.mjs'

const template = readFileSync('apps/dashboard/dist/client/index.html', 'utf8')
const [head, mount, tail] = template.replace('<!--app-status-->', '').split(/<!--app-(?:state|html)-->/)
const fixture = JSON.parse(readFileSync('apps/portfolio-service/dist/data.json', 'utf8')).state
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
  const response = await fetch(origin)
  assert.equal(response.status, 200)
  const {
    portfolio: { model: initial },
  } = JSON.parse((await response.text()).match(/id="pinia-state">(.+?)<\/script>/)[1])
  assert.deepEqual(initial, fixture)

  node.on('request', async (req, res) => {
    if (req.url !== '/') return res.writeHead(404).end()
    const state = { ...initial }
    const { html, stores } = await renderPage(state)
    const payload = JSON.stringify(stores).replace(
      /[<>&\u2028\u2029]/g,
      c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
    )
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.end(head + '<script type="application/json" id="pinia-state">' + payload + '</script>' + mount + html + tail)
  })
  node.listen(0, '127.0.0.1')
  await once(node, 'listening')
  const servers = { Node: node.address().port, Go: Number(new URL(origin).port) }
  await benchmark(servers, [{ path: '/', label: 'Dashboard' }], [1, 4, 16, 64])
} finally {
  node.close()
  go.kill()
}
