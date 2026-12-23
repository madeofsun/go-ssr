// Inventory only. Never load or execute code from the Vue checkout.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { version } from 'vue'
import { babelParse } from 'vue/compiler-sfc'

const file = new URL('../../../tests/vue-ssr.md', import.meta.url)
const url = `https://github.com/vuejs/core/blob/v${version}/packages/`
const digest = value => createHash('sha256').update(value).digest('hex')
const nodeStreamModes = new Set(['renderToNodeStream', 'pipeToNodeWritable'])

type Case = {
  path: string
  hash: string
  line: number
  title: string
}

type MatrixRow = Case & {
  status: string
  detail: string
  link: string
}

export const discover = (root: string) => {
  const cases: Case[] = []
  for (const pkg of ['compiler-ssr', 'server-renderer']) {
    const dir = join(root, 'packages', pkg, '__tests__')
    const specs = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter(f => f.endsWith('.spec.ts'))
      .sort()
    assert.ok(specs.length, `No tests under ${dir}`)

    for (const spec of specs) {
      const path = `${pkg}/__tests__/${spec}`
      const source = readFileSync(join(dir, spec), 'utf8')
      const hash = digest(source)
      const { program } = babelParse(source, { sourceType: 'module', plugins: ['typescript'] })
      const title = node => {
        if (node.type === 'StringLiteral') return node.value
        assert.equal(node.type, 'TemplateLiteral', `Review dynamic test in ${path}`)
        assert.equal(node.expressions.length, 0, `Review dynamic test in ${path}`)
        return node.quasis[0].value.cooked
      }
      // Vue repeats the same tests for each output API. Keep new modes visible for review.
      const calls = (body: typeof program.body, name: string) => {
        return body.flatMap(s =>
          s.type === 'ExpressionStatement' &&
          s.expression.type === 'CallExpression' &&
          s.expression.callee.type === 'Identifier' &&
          s.expression.callee.name === name
            ? [s.expression]
            : [],
        )
      }

      const modes = calls(program.body, 'testRender').map(call => title(call.arguments[0]))
      const trackedModes = modes.filter(mode => !nodeStreamModes.has(mode))
      const registrations = new Set()

      const labels = (label, each) => {
        const text = title(label)
        if (!each) return [text]
        assert.ok(
          each.type === 'ArrayExpression' && each.elements.length && text.match(/%[sj]/g)?.length === 1,
          `Review test format in ${path}`,
        )
        return each.elements.map(row => {
          const key = row?.type === 'ArrayExpression' ? row.elements[0] : row
          assert.ok(key, `Review test format in ${path}`)
          let value
          if (key.type === 'TemplateLiteral') {
            value = title(key)
          } else if (key.type === 'NullLiteral') {
            value = null
          } else if (key.type === 'Identifier' && key.name === 'undefined') {
            value = undefined
          } else {
            assert.ok(
              ['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(key.type),
              `Review test format in ${path}`,
            )
            value = key.value
          }

          return text.replace(/%[sj]/, mode => (mode === '%s' ? String(value) : String(JSON.stringify(value))))
        })
      }

      const visit = (body, parents) => {
        for (const statement of body) {
          const call = statement.expression
          if (call?.type !== 'CallExpression') continue
          const factory = call.callee.type === 'CallExpression' ? call.callee : null
          const name = factory ? factory.callee.object?.name : call.callee.name
          if (!['describe', 'test', 'it'].includes(name)) continue
          const [label, fn] = call.arguments
          let each
          if (factory) {
            const method = factory.callee.property?.name
            if (method === 'each' && factory.arguments.length === 1) {
              each = factory.arguments[0]
            } else {
              assert.ok(
                name === 'describe' &&
                  method === 'skipIf' &&
                  factory.arguments.length === 1 &&
                  source.slice(factory.arguments[0].start, factory.arguments[0].end) === '!global.gc',
                `Review test format in ${path}`,
              )
            }
          }

          registrations.add(call)
          for (const text of labels(label, each)) {
            const parts = [...parents, text]
            if (name === 'describe') {
              visit(fn.body.body, parts)
            } else {
              cases.push({ path, hash, line: call.loc.start.line, title: parts.join(' › ') })
            }
          }
        }
      }

      if (modes.length) {
        const suite = program.body.find(s => s.type === 'FunctionDeclaration' && s.id?.name === 'testRender')
        assert.ok(suite?.type === 'FunctionDeclaration')
        const [describe] = calls(suite.body.body, 'describe')
        const callback = describe.arguments[1]
        assert.ok(
          (callback.type === 'ArrowFunctionExpression' || callback.type === 'FunctionExpression') &&
            callback.body.type === 'BlockStatement',
        )
        for (const mode of trackedModes) visit(callback.body.body, [mode])
      } else {
        visit(program.body, [])
      }

      // Count declarations separately from expanded table rows. A skipped
      // or unfamiliar registration must never disappear from the inventory.
      const count = source.match(/^\s*(?:test|it|describe)\s*[.(]/gm)?.length ?? 0
      assert.ok(count && registrations.size + (modes.length ? 1 : 0) === count, `Review test format in ${path}`)
    }
  }

  return cases
}

const identity = row => row.path + ' / ' + row.title
const inventory = cases => digest(JSON.stringify(cases.map(c => [c.path, c.hash, c.line, c.title])))

const readMatrix = (source: string) => {
  const rows: MatrixRow[] = []
  let hash

  for (const line of source.split('\n')) {
    if (line.startsWith('<!-- spec ')) hash = line.match(/^<!-- spec ([a-f0-9]{64}) -->$/)?.[1]
    if (!line.startsWith('| [L')) continue
    const match = line.match(/^\| \[L(\d+)\]\((.+)\) \| `(.+)` \| (\w+) \| (.+) \|$/)
    assert.ok(match, `Invalid row: ${line}`)

    const [, number, link, title, status, detail] = match
    const path = link.split('/packages/')[1].split('#')[0]
    assert.ok(hash, 'Missing spec hash')

    rows.push({ path, hash, line: Number(number), title, status, detail, link })
  }

  return rows
}

const report = cases => {
  const lines = [
    `# Vue ${version} SSR compatibility`,
    '',
    'Each row represents one upstream test in its output mode. The line number links to Vue.',
    'Node.js stream modes (`renderToNodeStream` and `pipeToNodeWritable`) are outside the',
    'project scope. The matrix counts their shared tests once under `renderToString`.',
    '',
    'Passing means a unique [local template](../packages/compiler-vue/tests/ssr-parity.test.ts) exercises',
    'the behavior and must match Vue HTML in all four input states. Compiler rows compare',
    'observable output. Vue itself checks JavaScript snapshots and internal helpers too.',
    '',
    'Unsupported means the native subset lacks part of the behavior or an equivalent test.',
    'Excluded means the case targets an API outside the native template compiler.',
    'Run `npm run test:parity` to validate the mapping and execute the comparisons.',
    'See the [roadmap](../ROADMAP.md) for the update procedure.',
    '',
    `<!-- inventory ${inventory(cases)} -->`,
  ]
  let last

  for (const row of cases) {
    if (row.path !== last) {
      last = row.path
      lines.push(
        '',
        `## ${row.path.replace('/__tests__/', '/')}`,
        '',
        `<!-- spec ${row.hash} -->`,
        '',
        '| Vue | Suite and case | Status | Local test or reason |',
        '| --- | --- | --- | --- |',
      )
    }

    lines.push(`| [L${row.line}](${url}${row.path}#L${row.line}) | \`${row.title}\` | ${row.status} | ${row.detail} |`)
  }

  return lines.join('\n') + '\n'
}

// The offline check runs in the same process that registers the parity tests.
export const checkMatrix = (templates, source = readFileSync(file, 'utf8')) => {
  const rows = readMatrix(source)
  const names = new Set(templates.map(t => t.name))
  assert.equal(names.size, templates.length, 'Duplicate template name')

  const mapped = new Set()
  const counts = { Passing: 0, Unsupported: 0, Excluded: 0 }

  assert.ok(rows.length && rows.every(r => r.hash), 'Missing Vue inventory')
  assert.ok(
    source.includes(`<!-- inventory ${inventory(rows)} -->`),
    'Vue inventory changed. Recheck upstream sources.',
  )
  assert.equal(new Set(rows.map(identity)).size, rows.length, 'Duplicate Vue test')

  for (const row of rows) {
    const id = identity(row)
    assert.equal(row.link, `${url}${row.path}#L${row.line}`, id)
    assert.ok(Object.hasOwn(counts, row.status), `Unreviewed case: ${id}`)

    counts[row.status]++
    if (row.status === 'Passing') {
      const name = row.detail.match(/^`(\w+)`$/)?.[1]
      assert.ok(names.has(name), `Unknown local test for ${id}: ${row.detail}`)
      assert.ok(!mapped.has(name), `Local test mapped twice: ${name}`)
      mapped.add(name)
    } else {
      assert.ok(row.detail !== 'Needs classification' && /^[A-Za-z].+ \S/.test(row.detail), `Missing reason: ${id}`)
    }
  }

  assert.ok(source === report(rows), 'Unexpected change to Vue matrix format or version')
  return counts
}

export const refresh = (cases, source) => {
  const previous = new Map(readMatrix(source).map(row => [identity(row), row]))
  return report(
    cases.map(row => {
      const old = previous.get(identity(row))
      // Shared fixtures or assertions may change without a test being renamed.
      const status = old && old.hash === row.hash ? old.status : 'Review'
      return { ...row, status, detail: old?.detail ?? 'Needs classification' }
    }),
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [root, option] = process.argv.slice(2)
  assert.ok(root && (!option || option === '--update'), 'Usage: npm run check:upstream -- /path/to/vue-core [--update]')
  const cases = discover(root)
  const source = readFileSync(file, 'utf8')
  const next = refresh(cases, source)
  if (option === '--update') {
    writeFileSync(file, next)
    console.log('Review changed specs and classify new rows before running npm run test:parity.')
  } else {
    assert.ok(source === next, 'Vue specs changed. Review the diff with --update.')
    console.log(`Matched ${cases.length} upstream cases for Vue ${version}.`)
  }
}
