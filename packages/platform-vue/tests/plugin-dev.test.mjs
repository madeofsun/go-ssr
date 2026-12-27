import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { stripVTControlCharacters } from 'node:util'
import { chromium } from 'playwright'

test('a consumer app rediscovers client and paired plugins during development', { timeout: 60000 }, async t => {
  const root = mkdtempSync(join(tmpdir(), 'go-ssr-plugin-dev-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  cpSync(new URL('../../../tests/consumer/fixture/', import.meta.url), root, { recursive: true })
  symlinkSync(new URL('../../../samples/playground/node_modules/', import.meta.url), join(root, 'node_modules'), 'dir')
  const workspace = resolve(import.meta.dirname, '../../..')
  execFileSync('go', ['mod', 'edit', '-replace=github.com/madeofsun/go-ssr=' + workspace], { cwd: root })
  const cli = resolve(import.meta.dirname, '../dist/cli.js')
  const server = spawn(process.execPath, [cli, 'dev'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] })
  t.after(async () => {
    if (server.exitCode !== null || server.signalCode !== null) return
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
  })
  let origin
  const lines = createInterface({ input: server.stdout })
  for await (const line of lines) {
    origin = stripVTControlCharacters(line).match(/Local:\s+(http:\/\/\S+)/)?.[1]
    if (origin) break
  }
  assert.ok(origin)
  server.stdout.resume()
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  await page.goto(origin)
  const mounted = () => page.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__)
  await mounted()

  const plugins = join(root, 'src/plugins')
  mkdirSync(plugins, { recursive: true })
  const client = join(plugins, 'banner.client.ts')
  const types = () => readFileSync(join(root, '.go-ssr/application.d.ts'), 'utf8')
  writeFileSync(client, "export default {setup() { document.title = 'Banner' }}")
  await page.waitForFunction(() => document.title === 'Banner')
  assert.match(types(), /banner\.client/)

  rmSync(client)
  await page.waitForFunction(() => document.title !== 'Banner')
  await mounted()
  assert.doesNotMatch(types(), /banner\.client/)

  const native = join(plugins, 'label.go')
  const paired = join(plugins, 'label.ts')
  writeFileSync(
    native,
    `package plugins
import platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
var PluginLabel = platform.Plugin{Setup: func(ctx *platform.PluginContext) (platform.Services, error) {
  return nil, ctx.Publish("label", "Native")
}}`,
  )
  writeFileSync(
    paired,
    "export default {setup(ctx) { document.title = ctx.read('label'); return {provide:{label:document.title}} }}",
  )
  await page.waitForFunction(() => document.title === 'Native')
  assert.match(types(), /"label"/)
  rmSync(paired)
  rmSync(native)
  await page.waitForFunction(() => document.title !== 'Native')
  await mounted()
  assert.doesNotMatch(types(), /"label"/)
  assert.doesNotMatch(await (await fetch(origin)).text(), /id="plugin-state"/)

  const config = join(root, 'go-ssr.config.ts')
  const feature = join(root, 'feature.ts')
  const changeFeature = name =>
    writeFileSync(
      feature,
      `export default {
        name: 'feature',
        setup(ctx) {
          ctx.addCSS('./${name}.css')
          ctx.addTemplate({filename: 'marker.ts', contents: 'export default "${name}"'})
        }
      }`,
    )
  const checkFeature = async (name, color) => {
    await page.waitForFunction(expected => {
      const heading = document.querySelector('h1')
      return heading && getComputedStyle(heading).color === expected
    }, color)
    assert.equal(readFileSync(join(root, '.go-ssr/templates/marker.ts'), 'utf8'), `export default "${name}"`)
  }
  changeFeature('feature')
  writeFileSync(join(root, 'feature.css'), 'h1 {color: rgb(12, 34, 56)}')
  writeFileSync(join(root, 'updated.css'), 'h1 {color: rgb(78, 90, 12)}')
  writeFileSync(
    config,
    "import feature from './feature.ts'\n" +
      readFileSync(config, 'utf8').replace('vite: {', "extensions: [feature], watch: ['feature.ts'], vite: {"),
  )
  await checkFeature('feature', 'rgb(12, 34, 56)')
  changeFeature('updated')
  await checkFeature('updated', 'rgb(78, 90, 12)')
  changeFeature('feature')
  await checkFeature('feature', 'rgb(12, 34, 56)')
})
