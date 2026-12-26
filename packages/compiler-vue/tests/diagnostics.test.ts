import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { stripVTControlCharacters } from 'node:util'
import { compile, CompilerDiagnostic, formatDiagnostic, runGenerator, vueGoBoundaries } from '@go-ssr/compiler-vue'

const source = [
  "import { Routine } from '@go-ssr/runtime/async'",
  'export async function example() {',
  '  await Routine.parallel({',
  '    left: async () => {',
  "      await Routine.sleep('slow')",
  '    },',
  '  })',
  '}',
].join('\r\n')
const input = { packageName: 'demo', modules: { 'load.go.ts': source } }

const capture = action => {
  let diagnostic
  assert.throws(action, error => {
    assert.ok(error instanceof CompilerDiagnostic)
    diagnostic = error
    return true
  })
  return diagnostic
}

test('Go and Vite report the same argument range in a nested callback', () => {
  const native = capture(() => compile(input))
  const vite = vueGoBoundaries()
  vite.configResolved({ root: '/app', build: {} })
  const browser = capture(() => vite.transform(source, '/app/load.go.ts'))

  assert.equal(browser.message, native.message)
  assert.equal(native.filename, 'load.go.ts')
  assert.deepEqual(native.start, { line: 5, column: 27 })
  assert.deepEqual(native.end, { line: 5, column: 33 })
  assert.equal(
    native.message,
    [
      'load.go.ts:5:27: Expected a number of milliseconds',
      "5 |       await Routine.sleep('slow')",
      '  | ' + ' '.repeat(26) + '^^^^^^',
      'help  Pass a whole number from 0 to 2147483647.',
    ].join('\n'),
  )
})

test('script, template and syntax errors use original file coordinates', () => {
  const component = source =>
    compile({
      packageName: 'demo',
      components: {
        Page: { filename: 'Page.go.vue', source },
      },
    })
  const setup = capture(() =>
    component('<script setup lang="ts">\nconst a = 1 + missing\n</script><template><p/></template>'),
  )

  assert.deepEqual(setup.start, { line: 2, column: 15 })
  assert.match(setup.message, /\^{7}/)
  const template = capture(() => component('<template>\n  <div className="x"/>\n</template>'))

  assert.deepEqual(template.start, { line: 2, column: 8 })
  assert.match(template.message, /\^{13}/)
  const call = capture(() => component('<template>\n  <p>{{ title.toUpperCase() }}</p>\n</template>'))
  assert.equal(call.sourceLine.slice(call.start.column - 1, call.end.column - 1), 'title.toUpperCase()')

  const syntax = capture(() => compile({ packageName: 'demo', modules: { 'bad.go.ts': '\nconst = 4' } }))
  assert.match(syntax.message, /^bad\.go\.ts:2:7: .*\n2 \| const = 4/)
})

for (const [body, span, suggestion] of [
  ['const pending = read(2)', 'read(2)', 'const value = await read(...)'],
  ['return R.sleep(3)', 'R.sleep(3)', 'await R.sleep(...)'],
  ['const outer = R.CTX(); await R.withTimeout(5, async () => outer.cancelled)', 'outer', 'inside the task'],
  ['await R.parallel({ data: read(1) })', 'read(1)', 'async () => await load(...)'],
  ['try { return 1 } finally { await R.sleep(5) }', 'await R.sleep(5)', 'synchronous cleanup'],
]) {
  test('async diagnostics identify the exact expression in ' + body, () => {
    const source = `import { Routine as R } from '@go-ssr/runtime/async'
const read = async (n: number) => n
export async function inspect() {
  ${body}
}`
    const error = capture(() => compile({ packageName: 'demo', modules: { 'case.go.ts': source } }))

    assert.equal(error.start.line, 4)
    assert.equal(error.sourceLine.slice(error.start.column - 1, error.end.column - 1), span)
    assert.ok(error.hint.includes(suggestion), error.message)
  })
}

test('terminal colors preserve labels and respect NO_COLOR, TERM and redirection', t => {
  const { NO_COLOR, TERM } = process.env
  t.after(() => {
    for (const [key, value] of Object.entries({ NO_COLOR, TERM })) {
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  })
  delete process.env.NO_COLOR
  process.env.TERM = 'xterm'
  const diagnostic = capture(() => compile(input))
  const plain = formatDiagnostic(diagnostic, { isTTY: false })

  assert.equal(plain, 'error  ' + diagnostic.message)
  assert.ok(!plain.includes('\x1b'))
  const tty = { isTTY: true }
  const colored = formatDiagnostic(diagnostic, tty)
  assert.equal(stripVTControlCharacters(colored), plain)
  for (const token of ['error', "'slow'", '^^^^^^', 'help']) assert.ok(colored.includes('m' + token + '\x1b'))
  process.env.NO_COLOR = ''
  assert.equal(formatDiagnostic(diagnostic, tty), plain)

  delete process.env.NO_COLOR
  process.env.TERM = 'dumb'
  assert.equal(formatDiagnostic(diagnostic, tty), plain)
})

test('generator exits unsuccessfully with one plain diagnostic and preserves unexpected errors', () => {
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { compile, runGenerator } from '@go-ssr/compiler-vue'
    runGenerator(() => compile(${JSON.stringify(input)}))
  `,
    ],
    { cwd: import.meta.dirname, encoding: 'utf8' },
  )

  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.equal(result.stderr, 'error  ' + capture(() => compile(input)).message + '\n')

  const bug = new Error('compiler bug')
  assert.throws(
    () =>
      runGenerator(() => {
        throw bug
      }),
    error => error === bug,
  )
})

test('relative assets identify the original path and the embedded public directory', () => {
  const source = '<template>\n  <img src="./logo.svg">\n</template>'
  const components = { Page: { filename: 'Page.go.vue', source } }

  const error = capture(() => compile({ packageName: 'demo', components }))

  assert.deepEqual(error.start, { line: 2, column: 12 })
  assert.match(error.reason, /\.\/logo\.svg/)
  assert.match(error.hint, /public\/assets/)
})

test('setup variables cannot compile into the same Go local', () => {
  const source = `<script setup lang="ts">
const id = 'a'
const ID = 'b'
</script><template>{{ id }} {{ ID }}</template>`
  const components = { Page: { filename: 'Page.go.vue', source } }

  const error = capture(() => compile({ packageName: 'demo', components }))

  assert.deepEqual(error.start, { line: 3, column: 7 })
  assert.match(error.reason, /Conflicting Go name ID.*id at 2:7/)
})
