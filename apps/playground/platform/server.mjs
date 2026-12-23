import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import sirv from 'sirv'
import { navigate, publicState } from '../dist/server/entry-server.js'

const clientDir = new URL('../dist/client/', import.meta.url)
const template = readFileSync(new URL('index.html', clientDir), 'utf8')
const assets = sirv(fileURLToPath(clientDir))

export const referenceServer = loadState => {
  return createServer(async (req, res) => {
    if (req.url.startsWith('/assets/')) return assets(req, res)
    const path = req.url.split('?')[0]
    if (path === '/') return res.writeHead(302, { Location: '/reading' }).end()

    try {
      const controller = new AbortController()
      res.once('close', () => controller.abort())
      const match = await navigate(req.url, controller.signal)
      if (match.status === 302) return res.writeHead(302, { Location: match.location }).end()
      if (match.status !== 200) return res.writeHead(match.status).end()
      const input = await loadState(match.shelf)
      if (!input) return res.writeHead(404).end()
      const state = publicState(input)
      const { html, stores } = await match.render(state)
      const missingBook = match.id !== undefined && !state.books.some(book => book.id === match.id)
      const missing = match.name === 'notFound' || missingBook
      // Keep user text inside the JSON script, including literal </script>.
      const json = value => JSON.stringify(value).replaceAll('<', '\\u003c')
      const parts = { 'app-html': html, 'app-state': json(state), 'pinia-state': json(stores) }
      const page = template.replace(/<!--(app-html|app-state|pinia-state)-->/g, (_, part) => parts[part])
      res.writeHead(missing ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page)
    } catch (error) {
      if (res.destroyed) return
      if (error instanceof URIError) return res.writeHead(404).end()
      console.error(error)
      res.writeHead(500).end('Render failed')
    }
  })
}
