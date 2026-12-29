import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { generate } from '../dist/generate.js'
import { defineModule, defineProject, resolveProject } from '../dist/project.js'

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
    modules: [
      defineModule({
        name: 'labels',
        setup(_, ctx) {
          ctx.addTemplate({
            filename: 'label.go.ts',
            contents: async () => `export const title = (): string => ${JSON.stringify(await readFile(input, 'utf8'))}`,
          })
          ctx.addTypeTemplate({ filename: 'label.d.ts', contents: 'type Greeting = "First"' })
        },
      })(),
    ],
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
      modules: [
        defineModule({
          name: 'invalid',
          setup(_, ctx) {
            ctx.addTemplate({ filename: '../escaped.ts', contents: '' })
          },
        })(),
      ],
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

test('shared plugins reject arbitrary execution and missing native pairs', async t => {
  const root = await fixture(t)
  await mkdir(new URL('src/plugins/', root))
  await writeFile(new URL('src/App.go.vue', root), '<template><p>Home</p></template>')
  const file = new URL('src/plugins/time.go.ts', root)
  await writeFile(
    file,
    `import {definePlugin} from '@go-ssr/platform-vue'
export default definePlugin({setup() { return {provide:{now:Date.now()}} }})`,
  )
  const project = defineProject({ root, importPath: 'example.com/demo/.go-ssr/go' })
  await assert.rejects(generate(project), /time.go.ts:2:.*literal plugin data/)
  await rm(file)
  await writeFile(new URL('src/plugins/time.ts', root), 'export default {}')
  await assert.rejects(generate(project), /Missing Go plugin/)
})

test('paired provider spreads expose the same types to shared code and dependent plugins', async t => {
  const root = await fixture(t)
  await symlink(join(workspace, 'node_modules'), new URL('node_modules', root), 'dir')
  await mkdir(new URL('src/plugins/', root))
  await writeFile(new URL('src/plugins/session.go', root), 'package plugins')
  await writeFile(
    new URL('src/plugins/session.ts', root),
    `const base = { answer: 'old', enabled: true }
export default {
  setup() {
    const values = { ...base, answer: 42 }
    return { provide: { ...values } }
  }
}`,
  )
  await writeFile(
    new URL('consumer.ts', root),
    `import { definePlugin } from '@go-ssr/platform-vue'
import type { SharedContext } from './.go-ssr/application'
declare const shared: SharedContext
export default definePlugin({
  setup(ctx) {
    const answer: number = ctx.injections.answer
    const enabled: boolean = ctx.injections.enabled
    const values: typeof shared = { answer, enabled }
    const sameAnswer: number = shared.answer
  }
})`,
  )

  await generate({ root }, { typesOnly: true })
  execFileSync(
    process.execPath,
    [tsc, '--noEmit', '--strict', '--skipLibCheck', '--module', 'preserve', 'consumer.ts'],
    { cwd: root, encoding: 'utf8' },
  )

  await writeFile(
    new URL('src/plugins/session.ts', root),
    'export default { setup() { return { provide: { ...loadServices() } } } }',
  )
  await assert.rejects(generate({ root }, { typesOnly: true }), /Spread a static object into plugin services/)
})

for (const filename of ['application.d.ts', 'typed-router.d.ts']) {
  test('check detects stale and missing ' + filename + ' without rewriting it', async t => {
    const root = await fixture(t)
    const project = defineProject({ root })
    const declaration = new URL('.go-ssr/' + filename, root)
    const check = () => generate(project, { typesOnly: true, check: true })
    await generate(project, { typesOnly: true })
    const expected = await readFile(declaration, 'utf8')
    await check()

    await writeFile(declaration, 'stale')
    await assert.rejects(check(), error => error.message.includes(filename))
    assert.equal(await readFile(declaration, 'utf8'), 'stale')

    await rm(declaration)
    await assert.rejects(check(), error => error.message.includes(filename))
    await assert.rejects(readFile(declaration), { code: 'ENOENT' })

    await generate(project, { typesOnly: true })
    assert.equal(await readFile(declaration, 'utf8'), expected)
    await check()
  })
}
