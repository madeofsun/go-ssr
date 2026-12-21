import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { compile } from './index.mjs'

const source = readFileSync(new URL('../../tests/fixtures/sequential.go.ts', import.meta.url), 'utf8')
function generate(module, setup = '') {
  return compile({
    packageName: 'example',
    modules: { 'load.go.ts': module },
    components: { Page: { filename: 'Page.go.vue', source:
      `<script setup lang="ts">${setup}</script><template><p>Demo</p></template>` } },
  })
}

test('generated Go forwards the request through sequential calls and stops on failure or cancellation', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vue-loader-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'load.go')
  const tests = join(dir, 'load_test.go')
  const cleanup = readFileSync(new URL('../../tests/fixtures/cleanup.go.ts', import.meta.url), 'utf8')
  const code = compile({ packageName: 'example', modules: { 'load.go.ts': source, 'cleanup.go.ts': cleanup } })
  assert.doesNotMatch(code, /\bgo\s+\w+\(|context.Background|goroutine|\bchan\b/)
  // Observe the paired formatUTC call without introducing a mutable shared API.
  writeFileSync(file, code.replaceAll('ssr.FormatUTC(', 'observe(ssr.FormatUTC, '))
  writeFileSync(tests, readFileSync(new URL('./testdata/loaders_test.go', import.meta.url)))
  execFileSync('go', ['test', file, tests], { stdio: 'inherit' })
})

test('shared loader functions stay outside component setup', () => {
  assert.throws(() => generate(source, "import { resolveName } from './load.go'"), /Unsupported import: resolveName/)
})

for (const [body, failure] of [
  ['return read(key)', /Immediately await read/],
  ['const pending = read(key); return await pending', /Immediately await read/],
  ['read(key); return key', /Unawaited call/],
  ['return await read(key, key)', /Context is supplied automatically/],
  ['return await read(1)', /Expected string/],
  ['return await Promise.all([read(key)])', /Raw Promise helpers/],
  ['return await Task.parallel({})', /previously declared query or async loader/],
  ['return (await read(key)).name', /separate const/],
  ['const ctx = Task.CTX(); return ctx', /context cannot escape/],
  ['return Task.CTX().cancel()', /Unsupported expression/],
  ['return Task.CTX().signal', /read-only context/],
  ['const item = await read(key); item.name = key; return item', /Use const, await/],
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
    assert.throws(() => generate(source + `\nexport async function invalid(key: string) {\n  ${body}\n}`), error => {
      assert.match(error.message, /^load\.go\.ts:\d+:\d+:/)
      assert.match(error.message, failure)
      return true
    })
  })
}
