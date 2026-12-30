import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from '@go-ssr/compiler'

const source = readFileSync(new URL('../../../tests/fixtures/sequential.go.ts', import.meta.url), 'utf8')

const generate = (source: string) => compile({ packageName: 'example', modules: { 'load.go.ts': source } })

test('generated Go forwards the request through sequential calls and stops on failure or cancellation', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vue-loader-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'load.go')
  const tests = join(dir, 'load_test.go')
  const cleanup = readFileSync(new URL('../../../tests/fixtures/cleanup.go.ts', import.meta.url), 'utf8')
  const code = compile({ packageName: 'example', modules: { 'load.go.ts': source, 'cleanup.go.ts': cleanup } })
  assert.doesNotMatch(code, /\bgo\s+\w+\(|context.Background|goroutine|\bchan\b/)
  // Observe the paired formatUTC call without introducing a mutable shared API.
  writeFileSync(file, code.replaceAll('ssr.FormatUTC(', 'observe(ssr.FormatUTC, '))
  writeFileSync(tests, readFileSync(new URL('../testdata/loaders_test.go', import.meta.url)))
  execFileSync('go', ['test', file, tests], { stdio: 'inherit' })
})

test('a type-only result import supplies the Go package even when the loader always throws', () => {
  const code = generate(`
    import type { RoutineResult as Outcome } from '@go-ssr/runtime/async'
    export const unavailable = async (): Promise<Outcome<string>> => {
      throw Error('unavailable')
    }
  `)

  assert.match(code, /"github.com\/madeofsun\/go-ssr\/packages\/runtime\/go\/routine"/)
  assert.match(code, /\*routine\.Result\[string\]/)
})

test('an explicit callback must be assignable to the RoutineResult payload even without a return', () => {
  const module = `
    import { Routine, type RoutineResult } from '@go-ssr/runtime/async'
    export const invalid = async (): Promise<RoutineResult<string>> => {
      return await Routine.result(async (): Promise<number> => { throw Error('failed') })
    }
  `
  assert.throws(() => generate(module), /Expected string, got float64/)
})

test('nested result annotations check the inner payload and require both guards', () => {
  const module = `
    import { Routine, type RoutineResult as Outcome } from '@go-ssr/runtime/async'
    const inner = async () => await Routine.result(async () => 'ok')
    const outer = async (): Promise<Outcome<Outcome<string>>> => await Routine.result(inner())
  `
  assert.throws(
    () => generate(module + 'export const invalid = async (): Promise<Outcome<Outcome<number>>> => await outer()'),
    /Expected result:result:float64, got result:result:string/,
  )
  assert.throws(
    () =>
      generate(
        module + "export const invalid = async () => { const r = await outer(); return r.ok ? r.value.value : '' }",
      ),
    /Check result.ok/,
  )
})

test('nested widening requires matching wrappers, base types and absence states', () => {
  const module = `
    import { Routine, type RoutineResult as Outcome } from '@go-ssr/runtime/async'
    type Row = { key: string }
    const row = async (): Promise<Outcome<Row>> => await Routine.result(async () => ({ key: 'one' }))
    const nested = async () => await Routine.result(row())
    const nullable = async (): Promise<Outcome<Outcome<Row | null>>> => await nested()
  `
  assert.doesNotThrow(() => generate(module))
  for (const target of [
    'Outcome<Row | null>',
    'Outcome<Outcome<Row>>',
    'Outcome<Outcome<Row | undefined>>',
    'Outcome<Outcome<string | undefined>>',
    'Outcome<Outcome<Outcome<Row | null>>>',
  ]) {
    assert.throws(
      () => generate(module + `export const invalid = async (): Promise<${target}> => await nullable()`),
      /Expected result:.*got result:/,
    )
  }
})

test('result widening rejects narrower and unrelated payloads even with identical Go pointer types', () => {
  const module = `
    import { Routine, type RoutineResult } from '@go-ssr/runtime/async'
    type Row = { key: string }
    const item = async (): Promise<RoutineResult<Row | null>> => await Routine.result(async () => null)
  `

  for (const payload of ['Row', 'Row | undefined', 'string | undefined']) {
    assert.throws(
      () => generate(module + `export const invalid = async (): Promise<RoutineResult<${payload}>> => await item()`),
      /Expected result:.*got result:/,
    )
  }
})

test('result branches reject unrelated payloads and conflicting absence states in either order', () => {
  const module = `
    import { Routine, type RoutineResult } from '@go-ssr/runtime/async'
    type Row = { key: string }
    export const invalid = async (flag: boolean) => {
      const row: RoutineResult<Row | null> = await Routine.result(async () => null)
      const other: RoutineResult<Row | undefined> = await Routine.result(async () => undefined)
      const label = await Routine.result(async () => 'label')
  `
  for (const choice of ['row : other', 'other : row', 'row : label', 'label : row']) {
    assert.throws(
      () => generate(module + `return flag ? ${choice} }`),
      /Choose an optional object|Expected one base type/,
    )
  }
})

const testLoaderFixture = (t, name, check) => {
  const dir = mkdtempSync(join(tmpdir(), 'vue-' + name + '-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, name + '.go')
  const tests = join(dir, name + '_test.go')
  const module = readFileSync(new URL('../../../tests/fixtures/' + name + '.go.ts', import.meta.url), 'utf8')
  const code = compile({ packageName: 'example', modules: { [name + '.go.ts']: module } })
  check(code)
  assert.doesNotMatch(code, /map\[string\]any|context\.Background/)

  writeFileSync(file, code.replaceAll('ssr.FormatUTC(', 'observe(ssr.FormatUTC, '))
  writeFileSync(tests, readFileSync(new URL('../testdata/' + name + '_test.go', import.meta.url)))
  execFileSync('go', ['test', '-timeout=20s', file, tests], { stdio: 'inherit' })
}

test('generated Go joins typed parallel tasks in the active request', t => {
  testLoaderFixture(t, 'parallel', code => assert.match(code, /routine\.Parallel\(ctx,/))
})

test('generated Go propagates deadlines through sleeps, queries and parallel groups', t => {
  testLoaderFixture(t, 'timers', code => {
    assert.match(code, /routine\.Sleep\(ctx,/)
    assert.match(code, /routine\.WithTimeout\(ctx,/)
    assert.doesNotMatch(code, /\bgo\s+\w+\(|time\.Sleep/)
  })
})

for (const [body, failure] of [
  ['return Task.result(read(key))', /Immediately await Routine.result/],
  ['return await Task.result()', /Use await Routine.result/],
  ['return await Task.result(key)', /Use await Routine.result/],
  ['return await Task.result(read(key), read(key))', /Use await Routine.result/],
  ['return await Task.result(value => read(value))', /callback with no parameters/],
  ['return await Task.result(read(1))', /Expected string/],
  ['return await Task.result(() => [key].includes(key))', /async arrow callback/],
  ['return await Task.result([key].includes(key))', /async arrow callback/],
  ['return await Task.result(async () => read(key).name)', /Immediately await read/],
  ['return await Task.result(Promise.resolve(key))', /Raw Promise helpers/],
  ['const result = await Task.result(read(key)); return result.value', /Check result.ok/],
  ['const r = await Task.result(read(key)); if (r.ok === false) return r.value.name; return key', /Check result.ok/],
  ['const r = await Task.result(read(key)); if (false !== r.ok) throw r.error; return key', /Check !result.ok/],
  [
    'const r = await Task.result(read(key)); if (r.ok === (key === "")) return r.value.name; return key',
    /Check result.ok/,
  ],
  [
    'const a = await Task.result(read(key)); const b = await Task.result(read(key)); if (true === a.ok) return b.value.name; return key',
    /Check result.ok/,
  ],
  ['const result = await Task.result(read(key)); throw result.error', /Check !result.ok/],
  ['const result = await Task.result(read(key)); if (!result.ok) return result.error; return key', /only to rethrow/],
  ['const result = await Task.result(read(key)); if (result.ok) throw result.error; return key', /Check !result.ok/],
  [
    'const a = await Task.result(read(key)); const b = await Task.result(read(key)); return a.ok ? b.value.name : key',
    /Check result.ok/,
  ],
  ['const result = await Task.result(read(key)); if (result.ok) result.value.name = key; return key', /read-only/],
  ['return Task.isParallelError(key)', /requires one caught error/],
  ['return read(key)', /Immediately await read/],
  ['const pending = read(key); return await pending', /Immediately await read/],
  ['read(key); return key', /Unawaited call/],
  ['return await read(key, key)', /Context is supplied automatically/],
  ['return await read(1)', /Expected string/],
  ['return await Promise.all([read(key)])', /Raw Promise helpers/],
  ['return await setTimeout(1)', /Raw timers/],
  ['return Task.sleep(10)', /Immediately await Routine.sleep/],
  ['await Task.sleep()', /Use Routine.sleep/],
  ['await Task.sleep(1, 2)', /Use Routine.sleep/],
  ['await Task.sleep(key)', /number of milliseconds/],
  ['await Task.sleep(-1)', /integer milliseconds/],
  ['await Task.sleep(0.5)', /integer milliseconds/],
  ['const unused = await Task.sleep(1)', /typed local value/],
  ['const pending = Task.withTimeout(1, async () => key)', /Immediately await Routine.withTimeout/],
  ['await Task.withTimeout(10)', /Use Routine.withTimeout/],
  ['await Task.withTimeout(2147483648, async () => key)', /integer milliseconds/],
  ['await Task.withTimeout(10, read(key))', /callback with no parameters/],
  ['await Task.withTimeout(10, async (ctx) => key)', /callback with no parameters/],
  ['await Task.withTimeout(10, async () => read(key))', /Immediately await read/],
  ['const ctx = Task.CTX(); await Task.withTimeout(5, async () => ctx.cancelled)', /Cannot capture a parent/],
  [
    'const item = await read(key); await Task.withTimeout(10, async () => { item.name = key })',
    /Shared data is read-only/,
  ],
  ['try { return key } finally { await Task.sleep(1) }', /Cannot await in finally/],
  ['const x: string = await Task.withTimeout(1, async () => 1)', /Expected string/],
  ['return await Task.parallel({})', /non-empty object/],
  ['return await Task.parallel(key)', /non-empty object/],
  ['return await Task.parallel({ ...key })', /static task names/],
  ['return await Task.parallel({ [key]: async () => key })', /static task names/],
  ['return await Task.parallel({ id: async () => key, ID: async () => key })', /conflicting Go field/],
  ['return await Task.parallel({ a: async () => key, a: async () => key })', /Duplicate parallel task/],
  ['return await Task.parallel({ a: read(key) })', /callback with no parameters/],
  ['return await Task.parallel({ a: () => read(key) })', /callback with no parameters/],
  ['return await Task.parallel({ a: async (x: string) => x })', /callback with no parameters/],
  ['return await Task.parallel({ a: async () => read(key) })', /Immediately await read/],
  ['return Task.parallel({ a: async () => key })', /Immediately await Routine.parallel/],
  ['const ctx = Task.CTX(); return await Task.parallel({ a: async () => ctx.cancelled })', /Cannot capture a parent/],
  ['return await Task.parallel({ a: async () => Task.CTX() })', /context cannot escape/],
  [
    'const item = await read(key); await Task.parallel({ a: async () => { item.name = key } })',
    /Shared data is read-only/,
  ],
  ['const rows = [key]; await Task.parallel({ a: async () => { rows.push(key) } })', /push\(\) can mutate/],
  ['const { b } = await Task.parallel({ a: async () => key })', /Unknown destructuring field b/],
  ['const item: Item = await Task.parallel({ other: async () => key })', /Unknown parallel result/],
  ['const item: Item = await Task.parallel({ name: async () => 1 })', /Expected string/],
  ['const result = await Task.parallel({ a: async () => await warm() })', /standalone await/],
  ['return (await read(key)).name', /separate const/],
  ['const ctx = Task.CTX(); return ctx', /context cannot escape/],
  ['return Task.CTX().cancel()', /Unsupported expression/],
  ['return Task.CTX().signal', /read-only context/],
  ['const item = await read(key); item.name = key; return item', /Shared data is read-only/],
  ['return await lookup({ wrong: key })', /Missing record field/],
  ['try { return read(key) } catch { return null }', /Immediately await read/],
  ['try { await read(key) } catch (err) { return err }', /Caught errors/],
  ['try { await read(key) } catch ({message}) { return }', /Use catch/],
  ['try { await read(key) } catch { throw key }', /Only rethrow/],
  ['try { await read(key) } catch (e) {} throw e', /Only rethrow/],
  ['try { const item = await read(key) } catch { return item }', /Unknown identifier item/],
  ['return Task.isTimeout(key)', /requires one caught error/],
  ['try { return key } finally { return key }', /return or throw from finally/],
  ['try { return key } finally { if (key === "x") throw key }', /return or throw from finally/],
  ['try { await read(key) } finally { await read(key) }', /Cannot await in finally/],
  ['try { await read(key) } finally { const x = await read(key) }', /Cannot await in finally/],
  ['try { return key } finally { read(key) }', /synchronous helper calls/],
  ['try { await read(key) } catch (e) {} finally { const kind = Task.isTimeout(e) }', /requires one caught error/],
]) {
  test('reject loader: ' + body, () => {
    assert.throws(
      () => generate(source + `\nexport async function invalid(key: string) {\n  ${body}\n}`),
      error => {
        assert.match(error.message, /^load\.go\.ts:\d+:\d+:/)
        assert.match(error.message, failure)
        return true
      },
    )
  })
}

test('sequential callbacks can rebind locals before parallel readers and after their join', t => {
  const code = generate(`
    import { Routine } from '@go-ssr/runtime/async'
    export async function snapshot(): Promise<string> {
      let value = 'A'
      const initial = await Routine.withTimeout(1000, async () => {
        value = value + 'B'
        return value
      })
      const { first: part, ...rest } = await Routine.parallel({
        first: async () => value,
        second: async () => {
          let copy = value
          copy = copy + 'C'
          return copy
        },
      })
      const values: string[] = []
      const [before = value] = values
      value = part + rest.second
      return initial + before + value
    }
  `)
  const dir = mkdtempSync(join(tmpdir(), 'local-rebinding-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'load.go')
  const tests = join(dir, 'load_test.go')
  writeFileSync(file, code)
  writeFileSync(
    tests,
    `package example
    import ("context"; "testing")
    func TestSnapshot(t *testing.T) {
      got, err := Snapshot(context.Background(), nil)
      if err != nil || got != "ABABABABC" { t.Fatal(got, err) }
    }`,
  )
  execFileSync('go', ['test', file, tests], { stdio: 'inherit' })
})
