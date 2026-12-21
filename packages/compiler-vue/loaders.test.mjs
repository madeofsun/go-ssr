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
  const code = compile({ packageName: 'example', modules: { 'load.go.ts': source } })
  assert.doesNotMatch(code, /\bgo\s+\w+\(|context.Background|goroutine|\bchan\b/)
  writeFileSync(file, code)
  writeFileSync(tests, `package example
import (
  "context"
  "errors"
  "io"
  "net/http"
  "strings"
  "testing"
  "time"
  "vue-go-ssr/go/data"
)
type transport func(*http.Request) (*http.Response, error)
func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestLoader(t *testing.T) {
  client, err := data.NewClient("https://example.test", time.Second)
  if err != nil { t.Fatal(err) }
  type requestKey struct{}
  ctx, cancel := context.WithCancel(context.WithValue(context.Background(), requestKey{}, "request"))
  defer cancel()
  old := http.DefaultTransport
  defer func(){ http.DefaultTransport = old }()
  var calls []string
  var backupFails bool
  failed := errors.New("stop")
  http.DefaultTransport = transport(func(r *http.Request) (*http.Response, error) {
    if r.Context().Value(requestKey{}) != "request" { t.Fatal("lost request context") }
    key := r.URL.Query().Get("key")
    calls = append(calls, key)
    if key == "fail" { return nil, failed }
    if key == "backup" && backupFails { return nil, errors.New("secondary error") }
    if key == "timeout" { return nil, context.DeadlineExceeded }
    if key == "aborted" { return nil, context.Canceled }
    if key == "cancel" { cancel() }
    body := "{\\"name\\":\\"" + key + "+\\"}"
    return &http.Response{StatusCode:200, Header:http.Header{"Content-Type":{"application/json"}},
      Body:io.NopCloser(strings.NewReader(body))}, nil
  })
  if value, err := ResolveName(ctx, client, "a"); err != nil || value != "a+:a++" {
    t.Fatal(value, err)
  }
  if err := Warm(ctx, client); err != nil { t.Fatal(err) }
  if _, err := ResolveName(ctx, client, "fail"); !errors.Is(err, failed) { t.Fatal(err) }
  if got := strings.Join(calls, ","); got != "a,a+,warm,fail" { t.Fatal(got) }
  if got, err := Optional(ctx, client, "fail"); got != nil || err != nil { t.Fatal(got, err) }
  if got, err := Optional(ctx, client, "x"); err != nil || got.Name != "x+" { t.Fatal(got, err) }
  if got, err := Recover(ctx, client, "timeout"); err != nil || got != "late" { t.Fatal(got, err) }
  if got, err := Recover(ctx, client, "aborted"); err != nil || got != "aborted" { t.Fatal(got, err) }
  if _, err := Recover(ctx, client, "fail"); !errors.Is(err, failed) { t.Fatal(err) }
  if got, err := Retry(ctx, client, "fail"); err != nil || got != "backup+:backup++" { t.Fatal(got, err) }
  backupFails = true
  if _, err := Retry(ctx, client, "fail"); !errors.Is(err, failed) { t.Fatal(err) }
  calls = nil
  if got, err := Resume(ctx, client, "zero"); err != nil || got != 0 { t.Fatal(got, err) }
  if got, err := Resume(ctx, client, "fail"); err != nil || got != 42 { t.Fatal(got, err) }
  if err := RecoverVoid(ctx, client, "fail"); err != nil { t.Fatal(err) }
  if err := RecoverVoid(ctx, client, "ok"); err != nil { t.Fatal(err) }
  if got, err := Recover(ctx, client, "cancel"); got != "" || !errors.Is(err, context.Canceled) { t.Fatal(got, err) }
  if _, err := ResolveName(ctx, client, "never"); !errors.Is(err, context.Canceled) { t.Fatal(err) }
  if got := strings.Join(calls, ","); got != "zero,fail,resumed,fail,ok,warm,cancel" { t.Fatal(got) }
}`)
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
]) {
  test('reject loader: ' + body, () => {
    assert.throws(() => generate(source + `\nexport async function invalid(key: string) {\n  ${body}\n}`), error => {
      assert.match(error.message, /^load\.go\.ts:\d+:\d+:/)
      assert.match(error.message, failure)
      return true
    })
  })
}
