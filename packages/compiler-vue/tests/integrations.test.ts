import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { compileFiles, writeGenerated, type CompilerIntegration } from '@go-ssr/compiler-vue'

test('renders aliased Vue components with typed props, inherited attributes and named slots', t => {
  const root = mkdtempSync(fileURLToPath(new URL('../../../.vue-go-', import.meta.url)))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const integration = {
    source: '@example/panels',
    goImport: 'github.com/madeofsun/go-ssr/packages/compiler-vue/testdata/integration',
    types: new URL('../testdata/integration/panel.d.ts', import.meta.url),
    overrides: { Panel: 'Card' },
    components: { Panel: { attributes: true } },
  } satisfies CompilerIntegration
  const importPath = `github.com/madeofsun/go-ssr/${basename(root)}/generated`

  const files = compileFiles({
    packageName: 'views',
    importPath,
    integrations: [integration],
    readComponent(filename) {
      assert.equal(filename, 'src/InfoPanel.go.vue')
      return '<template><p>Local</p></template>'
    },
    components: {
      App: {
        filename: 'src/App.go.vue',
        exported: true,
        source: `<script setup lang="ts">
          import { Panel as InfoPanel } from '@example/panels'
          import Wrapped from './Wrapped.go.vue'
          import Local from './InfoPanel.go.vue'
        </script>
        <template><div><Wrapped id="outside"/><InfoPanel title="Hidden" :quiet="true">B</InfoPanel><Local/></div></template>`,
      },
      Wrapped: {
        filename: 'src/Wrapped.go.vue',
        source: `<script setup lang="ts">
          import { Panel as InfoPanel } from '@example/panels'
        </script>
        <template>
          <InfoPanel :title="'Title <ok>'" class="inside">
            A
            <template #footer><b>Footer</b></template>
          </InfoPanel>
        </template>`,
      },
    },
  })
  writeGenerated(join(root, 'generated'), files)
  const main = join(root, 'main.go')
  writeFileSync(
    main,
    `package main
    import "fmt"
    import "${importPath}"
    import "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
    func main() {
      var out ssr.Buffer
      views.RenderApp(&out)
      fmt.Print(out.String())
    }
  `,
  )

  assert.equal(
    execFileSync('go', ['run', main], { encoding: 'utf8' }),
    '<div><article class="inside" id="outside"><h2>Title &lt;ok&gt;</h2><!--[--> A <!--]--><!--[--><b>Footer</b><!--]--></article><article><!--[-->B<!--]--></article><p>Local</p></div>',
  )
})
