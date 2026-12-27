import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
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
  path.startsWith('assets/') && !/\/[._]/.test(path) && !/\.(br|gz)$/.test(path)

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

export const embeddedAssets = (precompress: boolean): Plugin => ({
  name: 'go-ssr-assets',
  apply: (config, env) => env.command === 'build' && !env.isSsrBuild && !config.build?.ssr,
  config: config => ({ build: { outDir: config.build?.outDir ?? 'dist/client' } }),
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
  writeBundle(options, bundle) {
    const root = options.dir
    if (!root) this.error('Expected a Vite client output directory')
    const index: Record<string, Asset> = {}

    // Include public/assets copied by Vite. Only fingerprinted bundle outputs
    // qualify for immutable caching.
    for (const file of readdirSync(join(root, 'assets'), { recursive: true, withFileTypes: true })) {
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

    writeFileSync(join(root, 'asset-index.json'), JSON.stringify(index))
  },
})
