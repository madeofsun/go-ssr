import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'
import { scanPages } from '@go-ssr/compiler-vue/routing'

const run = async (t, body: string, meta = 'loader: product') => {
  const root = mkdtempSync(join(tmpdir(), 'go-ssr-navigation-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  mkdirSync(join(root, 'src/loaders'))
  writeFileSync(
    join(root, 'src/pages/[id].go.vue'),
    `<script setup lang="ts">
    import product from '../loaders/product.go'
    definePage({ name: 'product', meta: { ${meta} } })
    </script><template><p>Product</p></template>`,
  )
  writeFileSync(join(root, 'src/loaders/product.go.ts'), body)
  return compile({ packageName: 'demo', pages: await scanPages({ root, check: true }), components: {} })
}

const loader = (statements: string) => `import { defineLoader } from '@go-ssr/runtime/router'
  export default defineLoader(async to => { ${statements} })`

test('page metadata registers a loader and compiles narrow and whole-collection route reads', async t => {
  const generated = await run(
    t,
    loader(`
    const id = to.params['id'] ?? 'id'
    const currency = to.query.currency
    if (currency === 'dynamic') {
      const field = to.query[id]
      if (field !== undefined) return
    }
    if (to.path === '/' || to.name === 'old' || to.fullPath === '/') return
  `),
  )

  assert.match(generated, /Loader: RouteLoaderProduct/)
  assert.match(generated, /Params\(\)\.Get\("id"\)/)
  assert.match(generated, /Query\(\)\.Get\("currency"\)/)
  assert.match(generated, /Query\(\)\.GetDynamic\(/)
  assert.match(generated, /to\.Path\(\)/)
  assert.match(generated, /to\.Name\(\)/)
  assert.match(generated, /to\.FullPath\(\)/)
})

test('navigation loaders reject redirects, writes and indirect page registrations', async t => {
  await assert.rejects(run(t, loader("return '/other'")), /must return void/)
  await assert.rejects(run(t, loader("to.params.id = 'other'")), /read.only|mutat|statement/i)
  await assert.rejects(run(t, loader('return'), 'loader: [product]'), /Import a navigation loader directly/)
  await assert.rejects(run(t, loader('return'), 'middleware: [product]'), /Import named middleware directly/)
  await assert.rejects(
    run(
      t,
      `import { defineLoader } from '@go-ssr/runtime/router'
      import { useQueryCache } from '@pinia/colada'
      export default defineLoader(async () => {
        const cache = useQueryCache()
        await cache.fetch(cache.ensure(options()))
      })`,
    ),
    /Await cache.refresh\(entry\) in a navigation loader/,
  )
})
