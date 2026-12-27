import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generate } from '../dist/generate.js'
import { defineProject, resolveProject } from '../dist/project.js'

const workspace = fileURLToPath(new URL('../../../', import.meta.url))
const tsc = join(workspace, 'node_modules/typescript/bin/tsc')

const fixture = async t => {
  const directory = await mkdtemp(join(tmpdir(), 'go-ssr-project-'))
  const root = pathToFileURL(directory + '/')
  t.after(() => rm(root, { force: true, recursive: true }))
  await mkdir(new URL('src/pages/', root), { recursive: true })
  await mkdir(new URL('dist/', root))
  await writeFile(new URL('src/pages/index.go.vue', root), '<template><p>Home</p></template>')
  return root
}

test('project templates supply TypeScript declarations and compile shared source to Go', async t => {
  const root = await fixture(t)
  const input = new URL('label.txt', root)
  const output = new URL('.go-ssr/go/', root)
  const importPath = 'test.local/project/.go-ssr/go'
  await writeFile(input, 'First')
  await writeFile(
    new URL('src/App.go.vue', root),
    `<script setup lang="ts">
import { title } from '../.go-ssr/templates/label.go'
const label = title()
</script>
<template><p>{{ label }}</p></template>`,
  )
  await writeFile(
    new URL('go.mod', root),
    `module test.local/project

go 1.26.0

require github.com/madeofsun/go-ssr v0.0.0

replace github.com/madeofsun/go-ssr => ${JSON.stringify(workspace)}
`,
  )
  await writeFile(new URL('types-test.ts', root), 'const title: Greeting = "First"')
  await writeFile(new URL('tsconfig.json', root), JSON.stringify({ include: ['types-test.ts', '.go-ssr/types.d.ts'] }))

  const project = defineProject({
    root,
    importPath,
    setup(ctx) {
      ctx.addTemplate({
        filename: 'label.go.ts',
        contents: async () => `export const title = (): string => ${JSON.stringify(await readFile(input, 'utf8'))}`,
      })
      ctx.addTypeTemplate({ filename: 'label.d.ts', contents: 'type Greeting = "First"' })
    },
  })
  await generate(project, { typesOnly: true })
  execFileSync(process.execPath, [tsc, '--noEmit'], { cwd: root })
  await generate(project, { output })
  const nativeSource = new URL('go-ssr/templates/label.ts.go', output)
  assert.match(await readFile(nativeSource, 'utf8'), /return "First"/)
  execFileSync('go', ['test', '-mod=mod', './.go-ssr/go/...'], { cwd: root })

  await writeFile(input, 'Second')
  await assert.rejects(generate(project, { check: true, output }), /Stale project templates.*label.go.ts/)
  assert.match(await readFile(nativeSource, 'utf8'), /return "First"/)
  await generate(project, { output })
  await generate(project, { check: true, output })
  assert.match(await readFile(nativeSource, 'utf8'), /return "Second"/)

  await writeFile(new URL('src/App.go.vue', root), '<template><p>Home</p></template>')
  await generate(defineProject({ root, importPath }), { output })
  for (const output of [
    nativeSource,
    '.go-ssr/templates/label.go.ts',
    '.go-ssr/types/label.d.ts',
    '.go-ssr/types.d.ts',
  ]) {
    await assert.rejects(readFile(new URL(output, root)), { code: 'ENOENT' })
  }
})

test('project rejects templates that escape the output directory or conflict by filename', async t => {
  const root = await fixture(t)
  await assert.rejects(
    resolveProject({
      root,
      setup(ctx) {
        ctx.addTemplate({ filename: '../escaped.ts', contents: '' })
      },
    }),
    /Invalid template filename: \.\.\/escaped\.ts/,
  )
  await assert.rejects(
    resolveProject({
      root,
      setup(ctx) {
        ctx.addTypeTemplate({ filename: 'labels.d.ts', contents: '' })
        ctx.addTypeTemplate({ filename: 'Labels.d.ts', contents: '' })
      },
    }),
    /Conflicting templates.*labels\.d\.ts.*Labels\.d\.ts/,
  )
})
