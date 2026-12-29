import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { get } from 'node:http'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'

// Use raw HTTP. fetch transparently decompresses responses.
const request = (url, headers = {}) => {
  return new Promise((resolve, reject) => {
    get(url, { headers }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('error', reject)
      res.on('end', () =>
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        }),
      )
    }).on('error', reject)
  })
}

export const checkEmbeddedAssets = async url => {
  const page = await request(url, { 'Accept-Encoding': 'gzip, br' })
  assert.equal(page.status, 200)
  assert.doesNotMatch(page.headers['cache-control'] ?? '', /immutable/)
  assert.equal(page.headers['content-encoding'], undefined)
  assert.match(page.body.toString(), /<link rel="license" href="\/__static\/NOTICES.txt">/)

  const paths = [...page.body.toString().matchAll(/(?:src|href)="(\/__static\/[^"]+\.(?:js|css))"/g)]

  for (const ext of ['.js', '.css']) {
    const path = paths.find(([, filename]) => filename.endsWith(ext))?.[1]
    assert.ok(path, 'Missing ' + ext + ' in ' + url)
    const asset = new URL(path, url)
    const original = await request(asset)

    assert.equal(original.status, 200)
    assert.equal(original.headers['content-encoding'], undefined)
    assert.match(original.headers['content-type'], ext === '.js' ? /javascript/ : /text\/css/)
    assert.equal(original.headers.vary, 'Accept-Encoding')

    const tags = new Set([original.headers.etag])
    for (const [encoding, accept, decode] of [
      ['br', 'gzip, br', brotliDecompressSync],
      ['gzip', 'gzip, br;q=0', gunzipSync],
    ]) {
      const headers = { 'Accept-Encoding': accept }
      const result = await request(asset, headers)

      assert.equal(result.status, 200)
      assert.equal(result.headers['content-encoding'], encoding)
      assert.equal(result.headers['content-type'], original.headers['content-type'])
      assert.equal(result.headers['cache-control'], 'public, max-age=31536000, immutable')
      assert.equal(result.headers.vary, 'Accept-Encoding')
      assert.equal(Number(result.headers['content-length']), result.body.length)
      assert.ok(result.body.length < original.body.length)
      assert.deepEqual(decode(result.body), original.body)

      const tag = result.headers.etag
      assert.ok(tag && !tags.has(tag))
      tags.add(tag)
      const cached = await request(asset, { ...headers, 'If-None-Match': tag })

      assert.equal(cached.status, 304)
      assert.equal(cached.body.length, 0)
      assert.equal((await request(asset, { 'If-None-Match': tag })).status, 200)
    }
  }
}

export const checkNotices = async (origin, app) => {
  const url = origin + '/__static/NOTICES.txt'
  const original = await request(url)

  assert.equal(original.status, 200)
  assert.equal(original.headers['cache-control'], 'no-cache')
  const file = new URL(`../samples/${app}/dist/client/__static/NOTICES.txt`, import.meta.url)

  assert.deepEqual(original.body, readFileSync(file))

  assert.ok(original.headers.etag)
  assert.equal((await request(url, { 'If-None-Match': original.headers.etag })).status, 304)
}
