import { generate } from '../dist/generate.js'
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'
import { defineModule, defineProject, resolveProject } from '../dist/project.js'
import { projectVite } from '../dist/vite.js'

const fixture = async t => {
  const directory = await mkdtemp(join(tmpdir(), 'go-ssr-modules-'))
  const root = pathToFileURL(directory + '/')
  t.after(() => rm(root, { force: true, recursive: true }))
  return root
}

test('build modules receive options and register resources in dependency order', async t => {
  const root = await fixture(t)
  const initialized = []
  const auth = defineModule({
    name: '@example/auth',
    defaults: { title: 'Log in' },
    dependsOn: ['@example/session'],
    optionalDependencies: ['@example/ui', '@example/logging'],
    async setup({ title }, ctx) {
      await Promise.resolve()
      initialized.push(title)
      ctx.addPage({ filename: 'login/index.go.vue', source: new URL('./auth/login.go.vue', root) })
      ctx.addLayout({ filename: 'account.go.vue', source: './auth/layout.go.vue' })
      ctx.addMiddleware({ filename: 'auth.global.go.ts', source: './auth/middleware.go.ts' })
      ctx.addTemplate({ filename: 'auth.ts', contents: `export const title = ${JSON.stringify(title)}` })
      ctx.addTypeTemplate({ filename: 'auth.d.ts', contents: 'interface AuthOptions {}' })
    },
  })
  const session = defineModule({
    name: '@example/session',
    setup(_, ctx) {
      initialized.push('session')
      ctx.addPlugin({ filename: '01-session.go.ts', source: './session/service.go.ts' })
      ctx.addPlugin({ filename: '02-auth.client.ts', source: './session/consumer.ts' })
      ctx.addPlugin({ filename: '02-auth.go', source: './session/consumer.go' })
    },
  })
  const ui = defineModule({
    name: '@example/ui',
    setup(_, ctx) {
      initialized.push('ui')
      ctx.addCSS(new URL('./ui/reset.css', root))
      ctx.addCSS('ui-library/styles.css')
    },
  })

  const project = defineProject({ root, modules: [auth({ title: 'Sign in' }), ui(), session()] })
  const resolved = await resolveProject(project)

  assert.deepEqual(initialized, ['session', 'ui', 'Sign in'])
  assert.deepEqual([...resolved.pages], [['login/index.go.vue', 'auth/login.go.vue']])
  assert.deepEqual([...resolved.layouts], [['account.go.vue', 'auth/layout.go.vue']])
  assert.deepEqual([...resolved.middleware], [['auth.global.go.ts', 'auth/middleware.go.ts']])
  assert.deepEqual(
    [...resolved.plugins],
    [
      ['01-session.go.ts', 'session/service.go.ts'],
      ['02-auth.client.ts', 'session/consumer.ts'],
      ['02-auth.go', 'session/consumer.go'],
    ],
  )
  assert.deepEqual(resolved.css, [fileURLToPath(new URL('./ui/reset.css', root)), 'ui-library/styles.css'])
  assert.equal(resolved.templates.get('.go-ssr/templates/auth.ts'), 'export const title = "Sign in"')
  assert.match(resolved.templates.get('.go-ssr/types.d.ts'), /\.\/types\/auth\.d\.ts/)
})

test('build module options require the declared fields or provide defaults', async t => {
  const root = await fixture(t)
  const project = fileURLToPath(new URL('../dist/project.js', import.meta.url))
  const tsc = fileURLToPath(new URL('../../../node_modules/typescript/bin/tsc', import.meta.url))
  const test = new URL('module.mts', root)
  await writeFile(
    test,
    `import { defineModule } from ${JSON.stringify(project)}

const withDefaults = defineModule({ name: 'defaults', defaults: { label: 'Default' }, setup(options) {
  options.label.toUpperCase()
} })
withDefaults()
withDefaults({ label: 'Overridden' })
// @ts-expect-error Options take their types from the defaults.
withDefaults({ label: 10 })

const withRequired = defineModule<{ label: string }>({ name: 'required', setup(options) {
  options.label.toUpperCase()
} })
withRequired({ label: 'Required' })
// @ts-expect-error The label is required when the definition has no defaults.
withRequired()
`,
  )

  execFileSync(process.execPath, [
    tsc,
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    '--module',
    'nodenext',
    fileURLToPath(test),
  ])
})

test('build modules reject missing dependencies, cycles, and repeated names before setup', async t => {
  const root = await fixture(t)
  const setup = () => assert.fail('Invalid module graphs must fail before setup')
  const one = defineModule({ name: 'one', dependsOn: ['two'], setup })
  const two = defineModule({ name: 'two', optionalDependencies: ['one'], setup })

  await assert.rejects(resolveProject({ root, modules: [one()] }), /one requires missing module two/)
  await assert.rejects(resolveProject({ root, modules: [one(), two()] }), /dependency cycle: one -> two -> one/)
  await assert.rejects(resolveProject({ root, modules: [two(), two()] }), /Duplicate build module two/)
})

test('conflicting resources identify both module sources', async t => {
  const root = await fixture(t)
  const login = name =>
    defineModule({
      name,
      setup(_, ctx) {
        ctx.addPage({ filename: 'login.go.vue', source: `${name}/login.go.vue` })
      },
    })()

  await assert.rejects(
    resolveProject({ root, modules: [login('account'), login('admin')] }),
    /Conflicting pages resource login\.go\.vue: account\/login\.go\.vue \(account\) and admin\/login\.go\.vue \(admin\)/,
  )
})

test('a Vite client build uses module plugins, config, and styles', async t => {
  const root = await fixture(t)
  await mkdir(new URL('src/pages/', root), { recursive: true })
  await writeFile(new URL('src/pages/index.go.vue', root), '<template><p>Home</p></template>')
  await writeFile(new URL('index.html', root), '<script type="module" src="/entry.ts"></script>')
  await writeFile(new URL('entry.ts', root), 'import "./app.css"; console.log(MODULE_LABEL)')
  await writeFile(new URL('app.css', root), '.app { color: red }')
  await writeFile(new URL('theme.css', root), '.module { color: blue }')

  const theme = defineModule({
    name: 'theme',
    setup(_, ctx) {
      ctx.addCSS(new URL('./theme.css', root))
      ctx.extendViteConfig({ define: { MODULE_LABEL: JSON.stringify('configured-module') } })
      ctx.addVitePlugin({
        name: 'module-build-test',
        transform(code, id) {
          if (id.endsWith('/entry.ts')) return code + '\nconsole.log("registered-vite-plugin")'
        },
      })
    },
  })
  const project = await resolveProject({
    root,
    modules: [theme()],
    vite: { clientEntry: '/entry.ts', precompress: false },
  })
  await build({ ...projectVite(project), logLevel: 'silent', configFile: false })

  const assets = new URL('dist/client/__static/', root)
  const files = await readdir(assets)
  const css = await readFile(
    new URL(
      files.find(file => file.endsWith('.css')),
      assets,
    ),
    'utf8',
  )
  const js = await readFile(
    new URL(
      files.find(file => file.endsWith('.js')),
      assets,
    ),
    'utf8',
  )
  assert.match(css, /\.module.*\.app/s)
  assert.match(js, /configured-module/)
  assert.match(js, /registered-vite-plugin/)
})

test('module pages, middleware and layouts share application discovery and conflicts', async t => {
  const root = await fixture(t)
  for (const path of ['src/pages', 'account']) await mkdir(new URL(path, root), { recursive: true })
  const page = new URL('account/sign-in.go.vue', root)
  await writeFile(
    page,
    `<script setup lang="ts">definePage({ name: 'login', meta: { layout: 'account' } })</script><template><p>Sign in</p></template>`,
  )
  await writeFile(new URL('account/shell.go.vue', root), '<template><div><slot /></div></template>')
  await writeFile(
    new URL('account/access.go.ts', root),
    "import { defineRouteMiddleware } from '@go-ssr/runtime/router'\nexport default defineRouteMiddleware(async () => true)",
  )
  await writeFile(
    new URL('src/App.go.vue', root),
    `<script setup lang="ts">import { Layout, Page } from '@go-ssr/platform-vue'</script><template><Layout><Page /></Layout></template>`,
  )
  const account = defineModule({
    name: 'account',
    setup(_, ctx) {
      ctx.addPage({ filename: 'login.go.vue', source: page })
      ctx.addLayout({ filename: 'account.go.vue', source: 'account/shell.go.vue' })
      ctx.addMiddleware({ filename: 'access.global.go.ts', source: 'account/access.go.ts' })
    },
  })
  const project = defineProject({ root, modules: [account()], importPath: 'example.com/demo/.go-ssr/go' })
  await generate(project)
  const router = await readFile(new URL('.go-ssr/go/router.go', root), 'utf8')
  assert.match(router, /Name: "login"/)
  assert.match(router, /MiddlewareAccessGlobal/)
  assert.match(await readFile(new URL('.go-ssr/go/App.vue.go', root), 'utf8'), /RenderLayoutAccountWith/)
  assert.match(await readFile(new URL('.go-ssr/go/layouts/account.vue.go', root), 'utf8'), /RenderLayoutAccountWith/)
  assert.match(await readFile(new URL('.go-ssr/application.d.ts', root), 'utf8'), /LayoutName = "account"/)
  await writeFile(new URL('src/pages/login.go.vue', root), '<template><p>Other</p></template>')
  await assert.rejects(generate(project), /src\/pages\/login.go.vue and account\/sign-in.go.vue/)
})

test('module pages resolve siblings and named middleware from their real source directory', async t => {
  const root = await fixture(t)
  for (const dir of ['src/pages', 'account']) await mkdir(new URL(dir, root), { recursive: true })
  await writeFile(
    new URL('src/App.go.vue', root),
    `<script setup lang="ts">import { Layout, Page } from '@go-ssr/platform-vue'</script><template><Layout><Page /></Layout></template>`,
  )
  await writeFile(new URL('src/pages/Label.go.vue', root), '<template><p>Wrong label</p></template>')
  await writeFile(new URL('account/Label.go.vue', root), '<template><p>Account label</p></template>')
  await writeFile(
    new URL('account/sign-in.go.vue', root),
    `<script setup lang="ts">
      import Label from './Label.go.vue'
      import access from './guard.go'
      definePage({ name: 'login', meta: { middleware: [access] } })
    </script><template><Label /></template>`,
  )
  await writeFile(
    new URL('account/guard.go.ts', root),
    "import { defineRouteMiddleware } from '@go-ssr/runtime/router'\nexport default defineRouteMiddleware(async () => true)",
  )
  const account = defineModule({
    name: 'account',
    setup(_, ctx) {
      ctx.addPage({ filename: 'login.go.vue', source: 'account/sign-in.go.vue' })
      ctx.addMiddleware({ filename: 'access.go.ts', source: 'account/guard.go.ts' })
    },
  })

  await generate({ root, modules: [account()], importPath: 'example.com/demo/.go-ssr/go' })

  const output = new URL('.go-ssr/go/', root)
  const files = await readdir(output, { recursive: true })
  const generated = await Promise.all(
    files.filter(file => file.endsWith('.go')).map(file => readFile(new URL(file, output), 'utf8')),
  )
  assert.match(generated.join('\n'), /Account label/)
  assert.match(await readFile(new URL('router.go', output), 'utf8'), /MiddlewareAccess/)
  assert.match(await readFile(new URL('pages/login.vue.go', output), 'utf8'), /RenderPageLogin/)
})

test('named and global middleware resolve stores from the source directory in Go and Vite', async t => {
  const root = await fixture(t)
  for (const dir of ['src/pages', 'src/features/account', 'src/stores', 'stores']) {
    await mkdir(new URL(dir, root), { recursive: true })
  }
  await symlink(new URL('../node_modules', import.meta.url), new URL('node_modules', root), 'junction')
  await writeFile(new URL('src/App.go.vue', root), '<template><p>App</p></template>')
  await writeFile(
    new URL('src/pages/index.go.vue', root),
    `<script setup lang="ts">
      import access from '../features/account/guard.go'
      definePage({ meta: { middleware: [access] } })
    </script><template><p>Home</p></template>`,
  )
  const store = allowed => `import { defineStore } from 'pinia'
    import { ref } from 'vue'
    export const useAccountStore = defineStore('account', () => {
      const allowed = ref(${allowed})
      return { allowed }
    })`
  await writeFile(new URL('src/stores/account.go.ts', root), store(true))
  await writeFile(new URL('stores/account.go.ts', root), store(false))
  for (const name of ['guard', 'global']) {
    await writeFile(
      new URL(`src/features/account/${name}.go.ts`, root),
      `import { defineRouteMiddleware } from '@go-ssr/runtime/router'
      import { useAccountStore } from '../../stores/account.go'
      export default defineRouteMiddleware(async () => {
        const account = useAccountStore()
        return account.allowed
      })`,
    )
  }
  const account = defineModule({
    name: 'account',
    setup(_, ctx) {
      ctx.addMiddleware({ filename: 'access.go.ts', source: 'src/features/account/guard.go.ts' })
      ctx.addMiddleware({ filename: 'access.global.go.ts', source: 'src/features/account/global.go.ts' })
    },
  })

  const project = await generate({
    root,
    modules: [account()],
    sharedSources: ['src/stores/account.go.ts'],
    importPath: 'example.com/demo/.go-ssr/go',
    vite: { clientEntry: '/entry-client.ts', precompress: false },
  })

  const workspace = fileURLToPath(new URL('../../../', import.meta.url))
  await writeFile(
    new URL('go.mod', root),
    `module example.com/demo

go 1.26.0
require github.com/madeofsun/go-ssr v0.0.0
replace github.com/madeofsun/go-ssr => ${JSON.stringify(workspace)}
`,
  )
  await writeFile(
    new URL('access_test.go', root),
    `package demo

import (
	"testing"

	middleware "example.com/demo/.go-ssr/go/middleware"
	"github.com/madeofsun/go-ssr/go-forks/pinia"
	"github.com/madeofsun/go-ssr/go-forks/vue-router"
)

func TestAccess(t *testing.T) {
	ctx := router.WithApp(t.Context(), &router.App{Pinia: &pinia.Root{}})
	for _, guard := range []router.Middleware{middleware.MiddlewareAccess, middleware.MiddlewareAccessGlobal} {
		decision, err := guard(ctx, nil, nil, nil)
		if err != nil || decision != nil {
			t.Fatalf("expected access, got %v, %v", decision, err)
		}
	}
}
`,
  )
  execFileSync('go', ['test', '-mod=mod', '.'], { cwd: root })

  await writeFile(
    new URL('entry-client.ts', root),
    `import { createPinia } from 'pinia'
    import { Routine } from '@go-ssr/runtime/async'
    import { middleware } from './.go-ssr/templates/registrations.client'
    import access from './src/features/account/guard.go'
    const ctx = Routine.createContext({ app: { pinia: createPinia() } })
    export const decisions = Promise.all([access, middleware['access.global.go.ts']].map(guard => Routine.run(ctx, guard)))`,
  )
  const client = await build({
    ...projectVite(project),
    configFile: false,
    logLevel: 'silent',
    build: {
      rollupOptions: { input: fileURLToPath(new URL('entry-client.ts', root)), preserveEntrySignatures: 'strict' },
    },
  })
  const entry = client.output.find(file => file.isEntry)
  const { decisions } = await import(new URL('dist/client/' + entry.fileName, root))
  assert.deepEqual(await decisions, [true, true])
})

test('a generated shared plugin uses the current template on the first and subsequent runs', async t => {
  const root = await fixture(t)
  await mkdir(new URL('src/pages/', root), { recursive: true })
  await writeFile(new URL('src/pages/index.go.vue', root), '<template><p>Home</p></template>')
  await writeFile(new URL('src/App.go.vue', root), '<template><p>App</p></template>')
  const feature = defineModule({
    name: 'feature',
    setup({ label }, ctx) {
      const filename = 'feature.go.ts'
      const source = ctx.addTemplate({
        filename,
        contents: `import { definePlugin } from '@go-ssr/platform-vue'
export default definePlugin({ setup() { return { provide: { label: "${label}" } } } })`,
      })
      ctx.addPlugin({ filename, source })
    },
  })

  for (const label of ['First', 'Second']) {
    const project = { root, modules: [feature({ label })], importPath: 'example.com/demo/.go-ssr/go' }
    if (label === 'First') await generate(project, { typesOnly: true })
    await generate(project)

    const native = await readFile(new URL('.go-ssr/go/plugins.go', root), 'utf8')
    const browser = await readFile(new URL('.go-ssr/templates/feature.go.ts', root), 'utf8')
    assert.ok(native.includes(`"label": "${label}"`))
    assert.ok(browser.includes(`label: "${label}"`))
    await generate(project, { check: true })
  }
})

test('the Node plugin registry avoids evaluating browser modules with DOM dependencies', async t => {
  const root = await fixture(t)
  for (const path of ['src/pages', 'src/plugins']) await mkdir(new URL(path, root), { recursive: true })
  await writeFile(new URL('src/pages/index.go.vue', root), '<template><p>App</p></template>')
  await writeFile(new URL('src/plugins/dom.client.ts', root), 'export default { name: document.title, setup() {} }')
  await generate({ root }, { typesOnly: true })

  const registry = new URL('.go-ssr/templates/registrations.server.ts', root)
  const { plugins } = await import(registry.href)

  assert.deepEqual(plugins, {})
  const browser = await readFile(new URL('.go-ssr/templates/registrations.client.ts', root), 'utf8')
  assert.match(browser, /dom\.client/)
})
