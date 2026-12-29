import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { vueGo } from '../dist/vite.js'

const fixture = async t => {
  const dir = await mkdtemp(join(tmpdir(), 'go-ssr-assets-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const root = pathToFileURL(dir + '/')
  await symlink(new URL('../node_modules', import.meta.url), new URL('node_modules', root), 'junction')
  await mkdir(new URL('src/pages/', root), { recursive: true })
  await writeFile(new URL('index.html', root), '<script type="module" src="/entry.ts"></script>')
  await writeFile(new URL('entry.ts', root), 'window.pages = import.meta.glob("./src/pages/*.go.vue")')
  await writeFile(
    new URL('src/pages/about.go.vue', root),
    '<template><p>About</p></template><style scoped>p { color: blue }</style>',
  )
  await writeFile(
    new URL('src/pages/[id].go.vue', root),
    '<template><p>Book</p></template><style scoped>p { color: red }</style>',
  )
  const compile = output =>
    build({
      ...vueGo({ root, clientEntry: '/entry.ts', precompress: false }),
      logLevel: 'silent',
      configFile: false,
      build: { rollupOptions: { output } },
    })
  return { dir, root, compile }
}

const assetFileNames = '__static/[name]-[hash][extname]'
const chunkFileNames = '__static/[name]-[hash].js'
for (const [mode, output] of Object.entries({
  default: {},
  string: { assetFileNames, chunkFileNames },
  callback: { assetFileNames: () => assetFileNames, chunkFileNames: () => chunkFileNames },
})) {
  test(`Go serves dynamic page styles and preloads with ${mode} Vite filenames`, async t => {
    const { dir, root, compile } = await fixture(t)
    await compile(output)
    const manifest = JSON.parse(await readFile(new URL('dist/client/route-assets.json', root), 'utf8'))
    const pages = Object.values(manifest)
    assert.equal(pages.length, 2)
    const urls = pages.flatMap(page => {
      assert.ok(page.styles.length)
      assert.ok(page.modules.length)
      return [...page.styles, ...page.modules]
    })
    if (mode === 'callback') {
      assert.ok(urls.some(url => url.startsWith('/__static/about-') && url.endsWith('.css')))
      assert.ok(urls.some(url => url.startsWith('/__static/about.go-') && url.endsWith('.js')))
    }

    const probe = join(dir, 'probe.go')
    await writeFile(
      probe,
      `package main

import (
	"embed"
	"fmt"
	"io/fs"
	"net/http/httptest"
	"os"

	"github.com/madeofsun/go-ssr/packages/platform-vue/go/assets"
)

//go:embed all:dist/client
var files embed.FS

func main() {
	client, err := fs.Sub(files, "dist/client")
	if err != nil {
		panic(err)
	}
	handler, err := assets.New(client)
	if err != nil {
		panic(err)
	}

	for _, path := range os.Args[1:] {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest("GET", path, nil))
		if response.Code != 200 {
			fmt.Println(path, response.Code)
		}
	}
}
`,
    )
    const failures = execFileSync('go', ['run', probe, ...urls], { encoding: 'utf8' })
    assert.equal(failures, '')
  })
}

test('a route asset under a hidden directory fails the build with its filename', async t => {
  const { compile } = await fixture(t)
  await assert.rejects(
    compile({ assetFileNames: () => '__static/_private/[name].css' }),
    /__static\/_private\/[^/]+\.css/,
  )
})
