import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { compileFiles, writeGenerated } from '@go-ssr/compiler-vue'

const project = t => {
  // Use the workspace module so the fixture can import the real SSR runtime.
  const dir = mkdtempSync(fileURLToPath(new URL('../../../.vue-go-', import.meta.url)))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, output: join(dir, '.go-ssr/go'), importPath: `github.com/madeofsun/go-ssr/${basename(dir)}/.go-ssr/go` }
}

test('Vue runtime imports, router aliases and local generated packages resolve independently', () => {
  const files = compileFiles({
    packageName: 'vueApp',
    importPath: 'example.org/shop/.go-ssr/go',
    runtimeModule: 'example.org/team/ssr',
    modules: {
      'src/router.go.ts': `import type { RouteRecordRaw } from 'vue-router'
        import Home from './pages/Home.go.vue'
        export const routes: RouteRecordRaw[] = [{ name: 'home', path: '/', component: Home }]`,
    },
    components: {
      App: {
        filename: 'src/App.go.vue',
        source: `<script setup lang="ts">import { RouterView } from 'vue-router'</script><template><RouterView/></template>`,
      },
      Home: { filename: 'src/pages/Home.go.vue', source: '<template><p>Home</p></template>' },
    },
  })

  assert.ok(files.get('router.ts.go').includes('"example.org/team/ssr/go-forks/vue-router"'))
  assert.ok(files.get('App.vue.go').includes('"example.org/team/ssr/packages/runtime/go/ssr"'))
  assert.ok(files.get('App.vue.go').includes('"example.org/shop/.go-ssr/go/pages"'))
})

test('nested sources render through Go packages with typed props, functions and scoped slots', t => {
  const { dir, output, importPath } = project(t)
  const files = compileFiles({
    packageName: 'vueApp',
    importPath,
    modules: {
      'src/shared/items.go.ts': `
        export type Item = { readonly title: string }
        export function label(item: Item): string { return 'Title ' + item.title }
      `,
    },
    components: {
      App: {
        filename: 'src/App.go.vue',
        exported: true,
        source: `<script setup lang="ts">
          import Card from './components/list/Card.go.vue'
          import type { Item } from './shared/items.go'
          const props = defineProps<Item>()
        </script>
        <template><div>📖<Card :item="props" v-slot="{ title }">{{ title }}</Card></div></template>`,
      },
      Card: {
        filename: 'src/components/list/Card.go.vue',
        source: `<script setup lang="ts">
          import { type Item, label } from '../../shared/items.go'
          const props = defineProps<{ readonly item: Item }>()
        </script>
        <template><section><slot :title="label(props.item)" /></section></template>`,
      },
    },
  })

  assert.deepEqual([...files.keys()].sort(), ['App.vue.go', 'components/list/Card.vue.go', 'shared/items.ts.go'])
  assert.match(files.get('App.vue.go'), /\/\/ Source: src\/App\.go\.vue/)
  assert.doesNotMatch(files.get('shared/items.ts.go'), /import |func RenderApp/)
  assert.match(files.get('components/list/Card.vue.go'), /type CardProps struct/)

  writeGenerated(output, files)
  writeGenerated(output, files, { check: true })
  const main = join(dir, 'main.go')
  writeFileSync(
    main,
    `package main
    import "fmt"
    import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
    import "${importPath}"
    import shared "${importPath}/shared"
    func main() {
      var out ssr.Buffer
      vueApp.RenderApp(&out, &shared.Item{Title: "<book>"})
      fmt.Print(out.String())
    }`,
  )

  assert.equal(
    execFileSync('go', ['run', main], { encoding: 'utf8' }),
    '<div>📖<section><!--[-->Title &lt;book&gt;<!--]--></section></div>',
  )
})

test('identical inferred types and ClientOnly fallbacks never add reverse package imports', t => {
  const { output, importPath } = project(t)
  const widgets = `import ClientOnly from '@go-ssr/runtime/ClientOnly.go.vue'`
  const body = `<slot :title="'ok'"/><ClientOnly><template #fallback>Loading</template></ClientOnly>`
  const files = compileFiles({
    packageName: 'vueApp',
    importPath,
    components: {
      App: {
        filename: 'src/App.go.vue',
        exported: true,
        source: `<script setup lang="ts">${widgets}
          import Child from './parts/Child.go.vue'
        </script><template><div>${body}<Child/></div></template>`,
      },
      Child: {
        filename: 'src/parts/Child.go.vue',
        source: `<script setup lang="ts">${widgets}</script><template><aside>${body}</aside></template>`,
      },
    },
  })

  assert.deepEqual([...files.keys()], ['App.vue.go', 'parts/Child.vue.go'])
  assert.ok(!files.get('parts/Child.vue.go').includes(importPath))
  writeGenerated(output, files)
  execFileSync('go', ['build', importPath])
})

test('checking is read-only and generation prunes obsolete compiler output only', t => {
  const { output, importPath } = project(t)
  const files = compileFiles({
    packageName: 'vueApp',
    importPath,
    modules: { 'src/old/Item.go.ts': 'export type Item = { readonly name: string }' },
    components: {
      Item: { filename: 'src/Item.go.vue', source: '<template><p>ssr. json. fmt.</p></template>' },
    },
  })
  const check = () => writeGenerated(output, files, { check: true })

  assert.throws(check, /Stale Go source: .*Item.vue.go/)
  assert.equal(existsSync(output), false)
  writeGenerated(output, files)
  const old = join(output, 'old/Item.ts.go')
  const view = join(output, 'Item.vue.go')
  const extra = join(output, 'other.go')
  writeFileSync(extra, 'package other')
  writeFileSync(view, files.get('Item.vue.go') + '// stale')
  files.delete('old/Item.ts.go')

  assert.throws(check, /Item.vue.go, old\/Item.ts.go/)
  assert.equal(existsSync(old), true)
  assert.match(readFileSync(view, 'utf8'), /stale$/)

  writeGenerated(output, files)
  assert.equal(existsSync(old), false)
  assert.equal(readFileSync(extra, 'utf8'), 'package other')

  check()
  writeFileSync(view, 'package handwritten')
  assert.throws(() => writeGenerated(output, files), /Refusing to overwrite/)
})

test('reject unsafe source paths and ambiguous Go filenames', () => {
  const options = { packageName: 'vueApp' }
  const component = filename => ({ filename, source: '<template><p/></template>' })
  for (const file of ['../Escape', 'src/../Escape', 'src/_hidden', 'src/vendor/Item']) {
    assert.throws(() => compileFiles({ ...options, components: { App: component(file + '.go.vue') } }), /under src\//)
  }

  assert.throws(
    () =>
      compileFiles({
        ...options,
        components: {
          First: component('src/Item.go.vue'),
          Second: component('src/item.go.vue'),
        },
      }),
    /Conflicting Go output/,
  )
})

test('explain Go import cycles before writing a source tree', () => {
  assert.throws(
    () =>
      compileFiles({
        packageName: 'vueApp',
        importPath: 'example/.go-ssr/go',
        modules: { 'src/items.go.ts': 'export type Item = { readonly title: string }' },
        components: {
          App: {
            filename: 'src/App.go.vue',
            source: `<script setup lang="ts">
          import Card from './components/Card.go.vue'
          import type { Item } from './items.go'
          const props = defineProps<Item>()
        </script><template><Card :title="props.title"/></template>`,
          },
          Card: {
            filename: 'src/components/Card.go.vue',
            source: `<script setup lang="ts">
          import type { Item } from '../items.go'
          const props = defineProps<Item>()
        </script><template><p>{{ props.title }}</p></template>`,
          },
        },
      }),
    /Go import cycle.*move shared sources/,
  )
})

test('aliased imports of same-named records resolve to their own Go packages', t => {
  const { output, importPath } = project(t)
  const files = compileFiles({
    packageName: 'view',
    importPath,
    modules: {
      'src/a/types.go.ts': 'export type Item = { title: string }',
      'src/b/types.go.ts': 'export type Item = { label: string }',
    },
    components: {
      App: {
        filename: 'src/App.go.vue',
        source: `<script setup lang="ts">
          import type { Item as Book } from './a/types.go'
          import type { Item as Link } from './b/types.go'
          defineProps<{
            book: Book
            link: Link
          }>()
        </script>
        <template><div>{{ book.title }} {{ link.label }}</div></template>`,
      },
    },
  })

  writeGenerated(output, files)
  execFileSync('go', ['test', './...'], { cwd: output })
  assert.match(files.get('App.vue.go'), /Book\s+\*view\d+\.Item\b/)
  assert.match(files.get('App.vue.go'), /Link\s+\*view\d+\.Item\b/)
})
