import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from '@go-ssr/compiler-vue'

const source = readFileSync(new URL('../../../tests/fixtures/sequential.go.ts', import.meta.url), 'utf8')

const generate = (module, setup = '') => {
  return compile({
    packageName: 'example',
    modules: { 'load.go.ts': module },
    components: {
      Page: {
        filename: 'Page.go.vue',
        source: `<script setup lang="ts">${setup}</script><template><p>Demo</p></template>`,
      },
    },
  })
}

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

test('async setup only awaits typed, imported public loader results', () => {
  const load = setup => generate(source, "import { resolveName, ping } from './load.go'; " + setup)
  assert.match(load("const name = await resolveName('key')"), /ssr.Await/)
  assert.throws(() => load("const name = resolveName('key')"), /Immediately await/)
  assert.throws(() => load('const name = await resolveName(1)'), /Expected string/)
  assert.throws(() => load('const name = await ping()'), /public JSON data/)
  assert.throws(() => load('const name = await missing()'), /directly imported/)
  assert.throws(() => load('const name = await resolveName()'), /loader arguments/)
})

test('async setup requires a Suspense boundary on the exported render path', () => {
  const page = template =>
    compile({
      packageName: 'example',
      modules: { 'load.go.ts': source },
      components: {
        App: {
          filename: 'App.go.vue',
          exported: true,
          source: `<script setup lang="ts">import Child from './Child.go.vue'</script><template>${template}</template>`,
        },
        Child: {
          filename: 'Child.go.vue',
          source: `<script setup lang="ts">import { check } from './load.go'; const stopped = await check()</script><template>{{ stopped }}</template>`,
        },
      },
    })
  assert.throws(() => page('<Child/>'), /Suspense/)
  assert.match(page('<Suspense><Child/></Suspense>'), /ssr.Await/)
})

for (const [body, failure] of [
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
  ['const { b } = await Task.parallel({ a: async () => key })', /Unknown parallel result/],
  ['const { ...rest } = await Task.parallel({ a: async () => key })', /without rest or defaults/],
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
