import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { chromium } from 'playwright'
import { createLogger, createServer } from 'vite'

export const devServer = async (t, app, extra = []) => {
  // Exercise real saves without editing the developer's checkout or relying
  // on a previous production build.
  const workspace = resolve(import.meta.dirname, '../../..')
  const temp = realpathSync(mkdtempSync(join(tmpdir(), app + '-test-')))
  const root = join(temp, 'samples', app)
  const files = [
    'go.mod',
    'go.sum',
    'go-forks',
    'internal/notices',
    'packages/platform-vue/go',
    'packages/runtime/go',
    ...extra,
  ]
  for (const file of files) cpSync(join(workspace, file), join(temp, file), { recursive: true })
  for (const file of ['src', 'platform', 'index.html', 'package.json', 'vite.config.ts', 'tsconfig.json']) {
    cpSync(join(workspace, 'samples', app, file), join(root, file), { recursive: true })
  }
  symlinkSync(join(workspace, 'samples', app, 'node_modules'), join(root, 'node_modules'), 'dir')

  const logs = []
  const issues = []
  let starting = true
  const customLogger = createLogger('info', {
    allowClearScreen: false,
    console: {
      ...console,
      log: line => logs.push(stripVTControlCharacters(line)),
      error: line => {
        // The playground deliberately triggers compile errors after mounting.
        if (starting) issues.push(stripVTControlCharacters(line))
      },
    },
  })
  const server = await createServer({
    root,
    customLogger,
    cacheDir: join(temp, 'vite-cache'),
    server: { host: '127.0.0.1', port: 0, fs: { allow: [temp, workspace] } },
  })
  t.after(async () => {
    await server.close()
    rmSync(temp, { recursive: true, force: true })
  })
  await server.listen()
  const origin = server.resolvedUrls.local[0]
  const get = path => fetch(origin + path, { redirect: 'manual' })
  const browser = await chromium.launch(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.on('pageerror', e => issues.push(e.message))
  page.on('console', m => {
    if (/hydration/i.test(m.text())) issues.push(m.text())
  })
  const mounted = async () => {
    await page.waitForFunction(() => !!document.querySelector('#app')?.__vue_app__)
    starting = false
  }
  return { origin, get, root, temp, logs, browser, page, mounted, issues }
}
