import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'

type Asset = {
  immutable: boolean
  identity: string
  br?: string
  gzip?: string
}

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

// Go directory embeds skip names starting with a dot or underscore.
export const isIndexedAsset = (path: string) =>
  path.startsWith('__static/') && !/\/[._]/.test(path) && !/\.(br|gz)$/.test(path)

const compress = (path: string, bytes: Buffer, asset: Asset) => {
  const brotli = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })
  const gzip = gzipSync(bytes, { level: 9 })

  for (const [encoding, suffix, encoded] of [
    ['br', '.br', brotli],
    ['gzip', '.gz', gzip],
  ] as const) {
    if (encoded.length >= bytes.length) continue
    writeFileSync(path + suffix, encoded)
    asset[encoding] = digest(encoded)
  }
}

export const preloadImports = (): Plugin => ({
  name: 'go-ssr-preload-imports',
  enforce: 'pre',
  resolveId(source, importer, options) {
    if (source.endsWith('?preload')) return this.resolve(source.slice(0, -8), importer, { ...options, skipSelf: true })
  },
})

export const embeddedAssets = (precompress: boolean): Plugin => {
  let publicDir: string | false
  let appRoot: string
  const urls: Record<string, string> = {}
  let isAsset: (file: string) => boolean
  return {
    configResolved(config) {
      appRoot = config.root
      isAsset = config.assetsInclude
      publicDir = config.publicDir
      if (!publicDir) return
      for (const reserved of [
        'assets',
        '__static',
        '__data',
        'index.html',
        'route-assets.json',
        'asset-index.json',
        'asset-urls.json',
      ]) {
        if (existsSync(join(publicDir, reserved)))
          this.error(`Reserved public path: ${reserved}. Import application assets through Vite.`)
      }
    },
    name: 'go-ssr-assets',
    apply: (config, env) => env.command === 'build' && !env.isSsrBuild && !config.build?.ssr,
    config: config => ({ build: { assetsDir: '__static', outDir: config.build?.outDir ?? 'dist/client' } }),
    outputOptions(options) {
      // Vite sanitizes bracket names to underscores. A callback receives the
      // sanitized name, so preserve its pattern for already visible assets.
      const prefix = (pattern: string, kind: string) => pattern.replace(/(^|\/)\[name\]/, '$1' + kind + '-[name]')
      const { chunkFileNames, assetFileNames } = options
      if (typeof chunkFileNames === 'string') {
        options.chunkFileNames = prefix(chunkFileNames, 'chunk')
      } else if (chunkFileNames) {
        options.chunkFileNames = chunk => {
          const pattern = chunkFileNames(chunk)
          return /^[._]/.test(chunk.name) ? prefix(pattern, 'chunk') : pattern
        }
      }
      if (typeof assetFileNames === 'string') {
        options.assetFileNames = prefix(assetFileNames, 'asset')
      } else if (assetFileNames) {
        options.assetFileNames = asset => {
          const pattern = assetFileNames(asset)
          return asset.names.some(name => /^[._]/.test(name)) ? prefix(pattern, 'asset') : pattern
        }
      }
      return options
    },
    transform: {
      order: 'post',
      handler(code, id) {
        const file = id.split('?')[0]
        if (!isAsset(file) || !code.includes('data:')) return
        const match = code.match(/^\s*export default ("data:.*?")\s*;?\s*$/s)
        if (match) urls['/' + relative(appRoot, file).replaceAll('\\', '/')] = JSON.parse(match[1])
      },
    },
    writeBundle(options, bundle) {
      const root = options.dir
      if (!root) this.error('Expected a Vite client output directory')
      for (const entry of Object.values(bundle)) {
        if (entry.type !== 'asset') continue
        for (const path of entry.originalFileNames) {
          if (isAsset(path)) urls['/' + path] = '/' + entry.fileName
        }
      }
      writeFileSync(join(root, 'asset-urls.json'), JSON.stringify(urls))
      const index: Record<string, Asset> = {}

      const staticDir = join(root, '__static')
      const generated = existsSync(staticDir) ? readdirSync(staticDir, { recursive: true, withFileTypes: true }) : []
      for (const file of generated) {
        if (!file.isFile()) continue
        const path = join(file.parentPath, file.name)
        const name = relative(root, path).replaceAll('\\', '/')
        if (!isIndexedAsset(name)) continue

        const bytes = readFileSync(path)
        const asset = {
          immutable: Object.hasOwn(bundle, name) && /-[\w-]{8}\.\w+$/.test(name),
          identity: digest(bytes),
        }

        if (precompress && /\.(?:m?js|css|svg|txt|json|xml|wasm)$/i.test(name)) compress(path, bytes, asset)
        index['/' + name] = asset
      }

      if (publicDir && existsSync(publicDir)) {
        for (const file of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
          if (!file.isFile()) continue
          const name = relative(publicDir, join(file.parentPath, file.name)).replaceAll('\\', '/')
          index['/' + name] = { immutable: false, identity: digest(readFileSync(join(root, name))) }
        }
      }
      writeFileSync(join(root, 'asset-index.json'), JSON.stringify(index))
    },
  }
}
