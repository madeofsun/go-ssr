import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Serve one immutable snapshot per run. npm pack runs the same prepack hooks
// and applies the same file lists as a release, without a publish operation.
const packLibraries = () => {
  const directory = mkdtempSync(join(tmpdir(), 'go-ssr-pack-'))
  try {
    const packages = ['compiler', 'compiler-vue', 'runtime', 'platform-vue']
    const result = execFileSync(
      'npm',
      ['pack', '--silent', '--json', '--pack-destination', directory, ...packages.map(pkg => './packages/' + pkg)],
      { cwd: new URL('../', import.meta.url), encoding: 'utf8' },
    )

    return JSON.parse(result).map(({ filename, integrity, shasum }) => {
      const archive = join(directory, filename)
      const manifest = JSON.parse(execFileSync('tar', ['-xOf', archive, 'package/package.json'], { encoding: 'utf8' }))
      return { manifest, integrity, shasum, bytes: readFileSync(archive) }
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

// Only serve the packed libraries. No upstream proxy, credentials or writes.
export const startRegistry = async (port = 0) => {
  const libraries = packLibraries()
  const files = new Map([['/-/ping', '{}']])
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }

    const path = req.url.split('?')[0].replace(/%2f/gi, '/')
    const body = files.get(path)
    if (!body) {
      res.writeHead(404).end()
      return
    }

    res.writeHead(200, {
      'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    })
    res.end(body)
  })

  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port

  for (const { manifest, bytes, integrity, shasum } of libraries) {
    const { name, version } = manifest
    // Local iterations reuse the version. Never reuse a URL for different bytes.
    const path = '/' + name + '/-/' + shasum + '.tgz'
    const dist = { integrity, shasum, tarball: origin + path }
    files.set(path, bytes)
    files.set(
      '/' + name,
      JSON.stringify({
        name,
        'dist-tags': { latest: version },
        versions: { [version]: { ...manifest, dist } },
      }),
    )
  }

  return { origin, close: () => server[Symbol.asyncDispose]() }
}

if (import.meta.main) {
  const { origin } = await startRegistry(4873)
  console.log('Local packages are ready. Add this line to the consuming project’s .npmrc')
  console.log('@go-ssr:registry=' + origin + '/')
  console.log('Restart to repack after edits. Press Ctrl+C to stop.')
}
