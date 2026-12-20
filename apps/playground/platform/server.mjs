import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import sirv from 'sirv'
import { publicState, render } from '../dist/server/entry-server.js'

const clientDir = new URL('../dist/client/', import.meta.url)
const template = readFileSync(new URL('index.html', clientDir), 'utf8')
const assets = sirv(fileURLToPath(clientDir))

export function referenceServer(loadState) {
  return createServer(async (req, res) => {
    if (req.url.startsWith('/assets/')) return assets(req, res)
    if (req.url !== '/') return res.writeHead(404).end()

    try {
      const state = publicState(await loadState())
      const html = await render(state)
      // Keep user text inside the JSON script, including literal </script>.
      const json = JSON.stringify(state).replaceAll('<', '\\u003c')
      const page = template.replace(/<!--app-(html|state)-->/g,
        (_, part) => part === 'html' ? html : json)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page)
    } catch (error) {
      console.error(error)
      res.writeHead(500).end('Render failed')
    }
  })
}
