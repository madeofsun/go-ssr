import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile, compileFiles, writeGenerated } from '@go-ssr/compiler'

const setup = (t, countParameter = 'count: number') => {
  const root = mkdtempSync(join(tmpdir(), 'shared-integration-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const js = join(root, 'node_modules', '@example', 'library')
  const go = join(root, 'label')
  mkdirSync(js, { recursive: true })
  mkdirSync(go)
  writeFileSync(join(js, 'package.json'), JSON.stringify({ exports: { './format': { types: './format.d.ts' } } }))
  writeFileSync(
    join(js, 'format.d.ts'),
    `
    declare function makeLabel(name: string, ${countParameter}): string
    export { makeLabel as label }
    export declare const prefix: string
    export declare const wrong: number
    export declare function missing(): boolean
    export declare const id: string
    export declare const ID: string
  `,
  )
  writeFileSync(join(root, 'go.mod'), 'module example.test/paired\n\ngo 1.26.0\n')
  writeFileSync(
    join(go, 'label.go'),
    `package librarylabel
    import "fmt"
    const Prefix = "Item "
    const Wrong = "wrong"
    func MakeLabel(s string, n float64) string { return fmt.Sprintf("%s%.0f", s, n) }
  `,
  )

  const integration = {
    source: '@example/library/format',
    goImport: 'example.test/paired/label',
    include: ['label', 'prefix', 'wrong', 'missing'],
    overrides: { label: 'MakeLabel' },
  }
  const options = { root, integrations: [integration], packageName: 'labels' }
  const modules = {
    'src/nested/label.go.ts': `
      import { label as format, prefix as start } from '@example/library/format'
      export function showcase(n: number): string { return format(start, n) }
    `,
  }

  return { root, integration, options, modules }
}

test('resolves original JS exports from a subpath and links the aliased Go function and value', t => {
  const { root, options, modules } = setup(t)
  const files = compileFiles({ ...options, modules, importPath: 'example.test/paired/generated' })
  writeGenerated(join(root, 'generated'), files)
  writeFileSync(
    join(root, 'main.go'),
    `package main
    import "fmt"
    import labels "example.test/paired/generated/nested"
    func main() { fmt.Print(labels.Showcase(2)) }
  `,
  )

  assert.equal(execFileSync('go', ['run', 'main.go'], { cwd: root, encoding: 'utf8' }), 'Item 2')
  assert.match(compile({ ...options, modules }), /_integration1\.MakeLabel\(_integration1\.Prefix, argN\)/)
})

test('a supplied optional argument uses its declared Go value type', t => {
  const { options, modules } = setup(t, 'count?: number')
  const filename = 'src/nested/label.go.ts'

  const code = compile({ ...options, modules })

  assert.match(code, /_integration1\.MakeLabel\(_integration1\.Prefix, argN\)/)
  const omitted = modules[filename].replace('format(start, n)', 'format(start)')
  assert.throws(() => compile({ ...options, modules: { [filename]: omitted } }), /argument count/)
})

test('rejects duplicate registrations and translated Go name collisions', t => {
  const { integration, options, modules } = setup(t)

  assert.throws(
    () => compile({ ...options, modules, integrations: [integration, integration] }),
    /Duplicate compiler integration/,
  )
  assert.throws(
    () =>
      compile({
        ...options,
        modules,
        integrations: [{ ...integration, include: undefined }],
      }),
    /Exports (ID and id|id and ID).*both map to Go name ID/,
  )
})

test('diagnoses excluded exports, missing implementations and incompatible Go signatures at imports', t => {
  const { integration, options } = setup(t)
  const use = (symbol, entry = integration) =>
    compile({
      ...options,
      integrations: [entry],
      modules: {
        'src/name.go.ts': `import { ${symbol} } from '@example/library/format'\nexport function name(): number { return 1 }`,
      },
    })

  assert.throws(
    () => use('prefix', { ...integration, include: undefined, exclude: ['prefix'] }),
    /src\/name\.go\.ts:1:10: Export prefix .* excluded from SSR/,
  )
  assert.throws(
    () => use('missing'),
    /src\/name\.go\.ts:1:10: Incompatible Go implementation .*export missing\. undefined/,
  )
  assert.throws(
    () => use('wrong'),
    /src\/name\.go\.ts:1:10: Incompatible Go implementation .*export wrong\. cannot use/,
  )
  assert.throws(
    () => use('label', { ...integration, include: ['label'], overrides: { label: 'Wrong' } }),
    /Incompatible Go implementation .*export label\. cannot use/,
  )
})
