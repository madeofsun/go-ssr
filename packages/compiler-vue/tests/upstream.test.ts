import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkMatrix, discover, refresh } from '../dist/upstream.js'

test('matrix requires an explicit classification and unique executable evidence', () => {
  const cases = ['first', 'second'].map((title, i) => ({
    path: 'compiler-ssr/__tests__/example.spec.ts',
    line: i + 1,
    title,
    hash: '0'.repeat(64),
  }))
  const templates = [{ name: 'Example' }]
  const draft = refresh(cases, '')
  assert.throws(() => checkMatrix(templates, draft), /Unreviewed case/)

  const passing = 'Passing | `Example`'
  const pending = 'Review | Needs classification'
  const matrix = draft.replace(pending, passing).replace(pending, 'Unsupported | Missing feature')

  assert.deepEqual(checkMatrix(templates, matrix), { Passing: 1, Unsupported: 1, Excluded: 0 })
  assert.throws(() => checkMatrix([], matrix), /Unknown local test/)
  assert.throws(() => checkMatrix(templates, draft.replaceAll(pending, passing)), /mapped twice/)
  assert.throws(() => checkMatrix(templates, matrix.replace(/^\| \[L1.*\n/m, '')), /inventory changed/)
})

test('inventory skips only Node stream modes and reopens changed specs even when names stay the same', t => {
  const root = mkdtempSync(join(tmpdir(), 'vue-inventory-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))

  const spec = (pkg, code) => {
    const dir = join(root, 'packages', pkg, '__tests__')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'example.spec.ts'), code)
  }

  spec('compiler-ssr', "it('compile', () => {})")
  spec(
    'server-renderer',
    `
    testRender('renderToString')
    testRender('renderToNodeStream')
    testRender('pipeToNodeWritable')
    testRender('renderToWebStream')
    function testRender(type: string) {
      describe(type, () => {
        test('render', () => {})
      })
    }
  `,
  )
  const cases = discover(root)
  assert.deepEqual(
    cases.map(c => c.title),
    ['compile', 'renderToString › render', 'renderToWebStream › render'],
  )

  const matrix = refresh(cases, '').replaceAll('Review | Needs classification', 'Excluded | Test example')
  assert.equal(refresh(cases, matrix), matrix)
  spec('compiler-ssr', "it('compile', () => { expect(1).toBe(1) })")
  const changed = refresh(discover(root), matrix)

  assert.match(changed, /compile` \| Review/)
  assert.throws(() => checkMatrix([], changed), /Unreviewed case/)
  spec(
    'compiler-ssr',
    `
    describe.each([['root', 1], ['nested', 2]])('checkbox %s', () => {
      test.each([false, null, '', undefined])('value %j', () => {})
    })
    describe.skipIf(!global.gc)('watch', () => {
      it('cleanup', () => {})
    })
  `,
  )

  assert.deepEqual(
    discover(root)
      .filter(c => c.path.startsWith('compiler-'))
      .map(c => c.title),
    [
      ...['root', 'nested'].flatMap(mode =>
        ['false', 'null', '""', 'undefined'].map(value => `checkbox ${mode} › value ${value}`),
      ),
      'watch › cleanup',
    ],
  )

  spec('compiler-ssr', "test.each([])('compile', () => {})")
  assert.throws(() => discover(root), /Review test format/)
})
