import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'

const source = `import { defineQuery } from '@go-ssr/runtime/data'
export type Request = { page: string; range: string }
export type Response = { title: string }
export const load = defineQuery<Request, Response>('/api/view')`

const generate = (module, setup = '') => {
  return compile({
    packageName: 'demo',
    modules: { 'view.go.ts': module },
    components: {
      App: {
        filename: 'App.go.vue',
        source: `<script setup lang="ts">${setup}</script><template><p>Demo</p></template>`,
      },
    },
  })
}

test('query binds the literal path, query fields and response type in Go', () => {
  const go = generate(source)
  assert.match(go, /const LoadPath = "\/api\/view"/)
  assert.match(go, /func Load\(ctx context.Context, client \*data.Client, params Request\) \(\*Response, error\)/)
  assert.match(
    go,
    /data.Get\[Response\]\(ctx, client, LoadPath, url.Values\{"page": \{params.Page\}, "range": \{params.Range\}\}\)/,
  )
})

for (const [from, to, failure] of [
  ["'/api/view'", "'https://example.com'", /local \/api\//],
  ["'/api/view'", "'/api/../secrets'", /local \/api\//],
  ["'/api/view'", 'route', /literal local/],
  ['page: string', 'page?: string', /required strings/],
  ['page: string', 'page: number', /required strings/],
  ['<Request, Response>', '<Request, string>', /two named records/],
  ['export const', 'const', /exported constants/],
]) {
  test('reject invalid query ' + to, () => {
    assert.throws(() => generate(source.replace(from, to)), failure)
  })
}

test('queries cannot perform hidden I/O during template setup', () => {
  assert.throws(() => generate(source, "import { load } from './view.go'"), /Unsupported import: load/)
})

test('a POST query generates a typed JSON request without URL encoding', () => {
  const post = source.replace('page: string', 'page: number').replace("'/api/view'", "'/api/view', { method: 'POST' }")
  const go = generate(post)

  assert.match(go, /data.Post\[Response\]\(ctx, client, LoadPath, params\)/)
  assert.doesNotMatch(go, /"net\/url"/)
  assert.throws(() => generate(post.replace("'POST'", "'PUT'")), /GET.*POST/)
})

const mutation = source.replaceAll('defineQuery', 'defineMutation').replace('page: string', 'page: number')

test('a mutation generates a typed path without a native execution binding', () => {
  const go = generate(mutation)

  assert.match(go, /const LoadPath = "\/api\/view"/)
  assert.doesNotMatch(go, /func Load\(|data\.Post/)
  assert.throws(() => generate(mutation, "import { load } from './view.go'; load.useMutation()"), /Unsupported import/)
  assert.throws(
    () => generate(mutation + '\nexport const attempt = async () => await load({ page: 1, range: "6M" })'),
    /loader|routine/i,
  )
})
