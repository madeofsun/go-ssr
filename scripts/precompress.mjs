// Run after a Vite client build. Only public /assets URLs enter the Go index.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const root = 'dist/client'
const manifest = JSON.parse(readFileSync(join(root, '.vite/manifest.json'), 'utf8'))
const bundled = new Set(
  Object.values(manifest).flatMap(entry => [entry.file, ...(entry.css ?? []), ...(entry.assets ?? [])]),
)

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const index = {}

for (const file of readdirSync(join(root, 'assets'), { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue
  const path = join(file.parentPath, file.name)
  const name = relative(root, path).replaceAll('\\', '/')
  if (/\.(br|gz)$/.test(name) || /\/[._]/.test(name)) continue

  const bytes = readFileSync(path)
  const asset = {
    immutable: bundled.has(name) && /-[\w-]{8}\.\w+$/.test(name),
    identity: digest(bytes),
  }
  index['/' + name] = asset

  // Leave already compressed formats such as WOFF2 alone.
  if (!/\.(?:m?js|css|svg|txt|json|xml|wasm)$/i.test(name)) continue

  const brotli = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
  const gzip = gzipSync(bytes, { level: 9 })

  for (const [encoding, suffix, encoded] of [
    ['br', '.br', brotli],
    ['gzip', '.gz', gzip],
  ]) {
    if (encoded.length >= bytes.length) continue
    writeFileSync(path + suffix, encoded)
    asset[encoding] = digest(encoded)
  }
}

writeFileSync(join(root, 'asset-index.json'), JSON.stringify(index))
