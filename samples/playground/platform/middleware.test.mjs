import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createMemoryHistory, createRouter, isNavigationFailure, NavigationFailureType } from 'vue-router'
import { compile, vueGoBoundaries } from '@go-ssr/compiler-vue'
import { createNavigationGuard, defineRouteMiddleware } from '@go-ssr/runtime/router'
import { Routine } from '@go-ssr/runtime/async'
import { scanPages } from '@go-ssr/compiler-vue/routing'

const declaration = `import { defineRouteMiddleware } from '@go-ssr/runtime/router'
import { Routine } from '@go-ssr/runtime/async'
export default defineRouteMiddleware(`

const fixture = t => {
  const root = mkdtempSync(join(tmpdir(), 'vue-rules-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const dir of ['middleware', 'pages/books']) mkdirSync(join(root, 'src', dir), { recursive: true })

  const add = (name, source) => {
    writeFileSync(join(root, 'src', name), source)
  }

  add(
    'pages/books.go.vue',
    `<script setup lang="ts">
    import shelf from '../middleware/shelf.go'
    import { RouterView } from 'vue-router'
    definePage({ name: 'shelf', meta: { middleware: [shelf] } })
  </script><template><RouterView/></template>`,
  )
  add(
    'pages/books/[id].go.vue',
    `<script setup lang="ts">
    import item from '../../middleware/item.go'
    import shelf from '../../middleware/shelf.go'
    import { onBeforeRouteUpdate as update, onBeforeRouteLeave } from 'vue-router'
    import { confirmChange } from '../../utils/confirm.client.go'
    definePage({ name: 'book', meta: { middleware: [shelf, item] } })
    update(() => confirmChange(window.location.href))
    onBeforeRouteLeave(() => window.confirm('Leave?'))
  </script><template><p>Book</p></template>`,
  )

  for (const name of ['02-b.global', '01-a.global', 'shelf', 'item']) {
    add('middleware/' + name + '.go.ts', declaration + 'async () => true)')
  }

  return { root, add, scan: () => scanPages({ root, check: true }) }
}

test('global, layout and page rules compile once in order and execute in Go and JS', async t => {
  const { root, add, scan } = fixture(t)
  const rule =
    declaration +
    `async (to, from) => {
    if (from !== undefined) return false
    const id = to.params.id
    if (id === undefined) return false
    const result = await Routine.parallel({
      first: async () => { await Routine.sleep(0); return id },
      other: async () => true,
    })
    if (!import.meta.env.SSR) return '/books/browser'
    if (result.first === 'old') return { name: 'book', params: { id: 'new' } }
    return result.other
  })`
  add('middleware/item.go.ts', rule)
  const pages = await scan()
  assert.deepEqual(
    pages.routes.find(r => r.name === 'book').middleware,
    ['01-a.global', '02-b.global', 'shelf', 'item'].map(name => 'src/middleware/' + name + '.go.ts'),
  )

  const code = compile({ packageName: 'main', pages })
  assert.doesNotMatch(code, /confirmChange|onBeforeRoute|window/)
  const output = join(root, 'generated.go')
  writeFileSync(output, code)
  const runner = join(root, 'main.go')
  writeFileSync(
    runner,
    `package main
import ("context"; "fmt"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
func main() {
  out := ssr.Buffer{Route: MatchRoute("/books/old")}
  d, err := out.Route.Navigate(out.SetRequest(context.Background(), nil), "")
  if err != nil { panic(err) }
  fmt.Print(d.Path)
}`,
  )

  assert.equal(execFileSync('go', ['run', runner, output], { encoding: 'utf8' }), '/books/new')

  const plugin = vueGoBoundaries()
  plugin.api.registerPages(pages)
  plugin.configResolved({ root, build: { ssr: false } })
  const js = plugin
    .transform(rule, join(root, 'src/middleware/item.go.ts'))
    .code.replaceAll('import.meta.env.SSR', 'false')
    .replaceAll('@go-ssr/runtime/router', import.meta.resolve('@go-ssr/runtime/router'))
    .replaceAll('@go-ssr/runtime/async', import.meta.resolve('@go-ssr/runtime/async'))
  const module = await import('data:text/javascript,' + encodeURIComponent(js))
  assert.equal(await Routine.run(Routine.createContext(), module.default, { params: { id: 'old' } }), '/books/browser')
})

test('middleware diagnostics reject implicit next, raw promises, unknown targets and missing params', async t => {
  const { add, scan } = fixture(t)
  for (const [body, problem] of [
    ['to => true', /async \(to, from\)/],
    ['async (to, from, next) => true', /no next/],
    ['async (to, from) => from.name', /Unknown field/],
    ['async () => 42', /Return a boolean/],
    ['async () => Promise.resolve(true)', /Raw Promise/],
    ['async () => ({ name: "nope" })', /known literal route name/],
    ['async () => ({ name: "book" })', /Missing redirect param id/],
    ['async () => ({ name: "book", params: { id: 1 } })', /Expected string/],
    ['async to => { to.params.id = "x" }', /read-only/],
  ]) {
    add('middleware/item.go.ts', declaration + body + ')')
    const pages = await scan()
    assert.throws(
      () => compile({ pages, packageName: 'main' }),
      error => {
        assert.match(error.message, /middleware\/item.go.ts:\d+:\d+/)
        assert.match(error.message, problem)
        return true
      },
    )
  }

  add(
    'pages/books.go.vue',
    `<script setup lang="ts">
    definePage({ meta: { middleware: ['missing'] } })
  </script><template><p/></template>`,
  )

  await assert.rejects(scan(), /Import named middleware directly/)
})

const routerFor = (globals, middleware = [], app = { pinia: {} }) => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/:shelf',
        name: 'shelf',
        meta: { middleware },
        component: {},
        children: [{ path: 'books/:id', name: 'book', component: {}, meta: { middleware } }],
      },
    ],
  })
  router.beforeEach(createNavigationGuard({ app, globals, resolve: target => router.resolve(target) }))
  router.onError(() => {})
  return router
}

test('the real router repeats inherited middleware on param/query changes and isolates overlapping apps', async () => {
  const calls = []
  const global = defineRouteMiddleware(async (ctx, to, from) => {
    await Routine.sleep(ctx, 0)
    calls.push([ctx.app.pinia.id, to.params.id, from?.params.id, to.query.q])
  })
  let inherited = 0
  const layout = defineRouteMiddleware(async () => {
    inherited++
  })
  const a = routerFor([global], [layout], { pinia: { id: 1 } })
  const b = routerFor([global], [layout], { pinia: { id: 2 } })
  await Promise.all([a.push('/a/books/1'), b.push('/b/books/4')])
  await a.push('/a/books/2')
  await a.push('/a/books/2?q=x+y%2B&q=other')

  assert.deepEqual(
    calls.sort(([a], [b]) => a - b),
    [
      [1, '1', undefined, undefined],
      [1, '2', '1', undefined],
      [1, '2', '2', 'x y+'],
      [2, '4', undefined, undefined],
    ],
  )
  assert.equal(inherited, 4)
})

test('superseding navigation cancels a running Routine and ignores its late redirect', async () => {
  const started = Promise.withResolvers()
  let cancelled
  const router = routerFor([
    defineRouteMiddleware(async (ctx, to) => {
      if (to.path !== '/slow') return
      started.resolve()
      try {
        await Routine.sleep(ctx, 5000)
      } catch {
        cancelled = ctx.cancelled
      }

      return '/stale'
    }),
  ])
  const first = router.push('/slow')
  await started.promise
  await router.push('/new')

  assert.ok(isNavigationFailure(await first, NavigationFailureType.cancelled))
  assert.equal(cancelled, true)
  assert.equal(router.currentRoute.value.path, '/new')
})

test('redirect loops, external paths, malformed paths and failed middleware stop navigation', async () => {
  for (const [target, problem] of [
    ['/a', /Redirect loop/],
    ['/b', /Redirect loop/],
    ['//other', /Invalid internal/],
    ['/\\other', /Invalid internal/],
    ['/%2e%2e//other', /Invalid internal/],
    ['https://other', /Invalid internal/],
  ]) {
    const router = routerFor([defineRouteMiddleware(async (_, to) => (to.path === '/a' ? target : '/a'))])
    await assert.rejects(router.push('/a'), problem)
  }

  const router = routerFor([
    defineRouteMiddleware(async () => {
      throw new Error('test failure')
    }),
  ])

  await assert.rejects(router.push('/a'), /test failure/)
})

test('Pinia is explicitly scoped across awaits and cannot escape to parallel tasks', async t => {
  const { root, add, scan } = fixture(t)
  const store = `import { ref } from 'vue'
    import { defineStore } from 'pinia'
    export const usePolicy = defineStore('policy', () => {
      const allowed = ref(false)
      return { allowed }
    })`
  mkdirSync(join(root, 'src/stores'))
  add('stores/policy.go.ts', store)
  const modules = { 'src/stores/policy.go.ts': store }
  const header = "import { usePolicy } from '../stores/policy.go'\n" + declaration
  const body =
    header +
    `async () => {
    await Routine.sleep(0)
    const policy = usePolicy()
    return policy.allowed
  })`
  add('middleware/item.go.ts', body)
  const pages = await scan()
  const code = compile({ packageName: 'main', pages, modules })
  assert.match(code, /UsePolicy\(router.AppFrom\(ctx\).Pinia\)/)

  const plugin = vueGoBoundaries()
  plugin.api.registerPages(pages)
  plugin.configResolved({ root, build: { ssr: true } })
  const file = join(root, 'src/middleware/item.go.ts')
  const js = plugin.transform.call({ addWatchFile() {} }, body, file).code
  assert.match(js, /usePolicy\(__vueGoContext.app.pinia\)/)

  for (const [statement, error] of [
    ['policy.allowed = true', /read-only/],
    ['await Routine.parallel({ check: async () => policy.allowed })', /Read Pinia before/],
    [
      'await Routine.parallel({ check: async () => { const p = usePolicy(); return p.allowed } })',
      /sequential middleware/,
    ],
    ["return { name: 'missing' }", /known literal route name/],
  ]) {
    const source = header + `async () => { const policy = usePolicy(); ${statement} })`
    add('middleware/item.go.ts', source)
    const input = { packageName: 'main', pages: await scan(), modules }
    assert.throws(() => compile(input), error)
    assert.throws(() => plugin.transform.call({ addWatchFile() {} }, source, file), error)
  }
})

test('middleware distinguishes empty required catch-alls from omitted optional parameters', async () => {
  const calls = []
  const router = createRouter({
    history: createMemoryHistory(),
    strict: true,
    routes: ['/books/:id?', '/docs/:id(.*)+', '/all/:id(.*)'].map(path => ({ path, name: path, component: {} })),
  })
  router.beforeEach(
    createNavigationGuard({
      app: {},
      resolve: target => router.resolve(target),
      globals: [
        defineRouteMiddleware(async (_, to) => {
          calls.push([to.fullPath, to.params.id])
        }),
      ],
    }),
  )
  for (const path of ['/books?', '/docs/', '/all/']) await router.push(path)
  assert.deepEqual(calls, [
    ['/books', undefined],
    ['/docs/', ''],
    ['/all/', ''],
  ])
})

test('compiled middleware initializes once, replaces cached defaults and rejects invalid snapshots', async t => {
  const { root, add, scan } = fixture(t)
  const store = `import { defineStore } from 'pinia'
    import { ref, computed } from 'vue'
    import { load } from '../load.go'
    export const usePolicy = defineStore('policy', () => {
      const count = ref(0)
      const ready = computed(() => count.value > 0)
      async function initialize(n: number) {
        const value = await load(n)
        if (value < 0) return false
        count.value = value
        return true
      }
      return { count, ready, initialize }
    })`
  const loader = 'export async function load(n: number) { return n }'
  const modules = { 'src/load.go.ts': loader, 'src/stores/policy.go.ts': store }
  mkdirSync(join(root, 'src/stores'))
  add('stores/policy.go.ts', store)
  add('load.go.ts', loader)
  const start =
    "import { usePolicy } from '../stores/policy.go'\n" +
    declaration +
    'async to => { const policy = usePolicy(); if (policy.ready) return true; '
  const rule = start + "return await policy.initialize(to.params.id === 'bad' ? -1 : 7,) })"
  add('middleware/shelf.go.ts', rule)
  add('middleware/item.go.ts', start + 'return false })')
  const pages = await scan()
  const output = join(root, 'generated.go')
  writeFileSync(output, compile({ packageName: 'main', pages, modules }))
  const runner = join(root, 'main.go')
  writeFileSync(
    runner,
    `package main
import ("context"; "fmt"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
func main() {
  var out ssr.Buffer
  for _, path := range []string{"/books/bad", "/books/good", "/books/again"} {
    out.Route = MatchRoute(path)
    d, err := out.Route.Navigate(out.SetRequest(context.Background(), nil), "")
    if err != nil { panic(err) }
    fmt.Println(d != nil && d.Blocked, out.Pinia.State()["policy"].(*PolicyState).Count)
  }
}`,
  )

  assert.equal(execFileSync('go', ['run', runner, output], { encoding: 'utf8' }), 'true 0\nfalse 7\nfalse 7\n')

  const plugin = vueGoBoundaries()
  plugin.configResolved({ root, build: { ssr: false } })
  const transform = source =>
    plugin.transform.call({ addWatchFile() {} }, source, join(root, 'src/middleware/shelf.go.ts'))
  assert.match(transform(rule).code, /: 7, __vueGoContext,\)/)

  for (const [statement, error] of [
    ['return await policy.initialize()', /Expected 1 argument/],
    ["return await policy.initialize('bad')", /Expected float64/],
    ['return policy.initialize(1)', /await|unsupported|expected/i],
    ['await policy.initialize(1)', /directly/],
    ['try { return await policy.initialize(1) } catch { return false }', /outside try/],
    ['await Routine.parallel({ a: async () => await policy.initialize(1) })', /directly|concurrent/],
  ]) {
    const source = start + statement + ' })'
    add('middleware/shelf.go.ts', source)
    const input = { packageName: 'main', pages: await scan(), modules }
    assert.throws(() => compile(input), error)
    assert.throws(() => transform(source), error)
  }
})
test('middleware refreshes, reads and forces shared Colada queries on the request cache', async t => {
  const { root, add, scan } = fixture(t)
  const source = `import {defineQueryOptions} from '@pinia/colada'
 const load = async (id:string) => id
 export const itemQuery = defineQueryOptions((id:string)=>({
 key:['book',id],query:()=>load(id)
 }))`
  add('queries.go.ts', source)
  const modules = { 'src/queries.go.ts': source }
  const start =
    `import {useQueryCache as useCache} from '@pinia/colada'
 import {itemQuery} from '../queries.go'
 ` +
    declaration +
    `async to => {
 const cache=useCache()
 const id=to.params.id ?? ''
 const query=itemQuery(id)
 const entry=cache.ensure(query)
 `
  const rule =
    start +
    `const first=await cache.refresh(entry)
 if(first.data==='blocked')return false
 await cache.fetch(cache.ensure(itemQuery(id)))
 return true })`
  add('middleware/item.go.ts', rule)
  const pages = await scan()
  const output = join(root, 'generated.go')
  writeFileSync(output, compile({ packageName: 'main', pages, modules }))
  const runner = join(root, 'main.go')
  writeFileSync(
    runner,
    `package main
 import ("context"; "fmt"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr";"github.com/madeofsun/go-ssr/go-forks/colada")
 func main(){
 for _,seed:=range []string{"blocked","cached"}{
 var out ssr.Buffer
 out.Route=MatchRoute("/books/42")
 colada.Ensure(out.QueryCache(),ItemQuery("42")).Seed(seed)
 d,err:=out.Route.Navigate(out.SetRequest(context.Background(),nil),"")
 if err!=nil{panic(err)}
 fmt.Println(d!=nil && d.Blocked,out.QueryCache().Snapshot()[0].Data)
 }
 }`,
  )
  assert.equal(execFileSync('go', ['run', runner, output], { encoding: 'utf8' }), 'true blocked\nfalse 42\n')
  const plugin = vueGoBoundaries()
  plugin.configResolved({ root, build: { ssr: false } })
  const transform = source =>
    plugin.transform.call({ addWatchFile() {} }, source, join(root, 'src/middleware/item.go.ts'))
  assert.match(transform(rule).code, /useCache\(__vueGoContext.app.pinia\)/)
  assert.match(transform(rule).code, /CacheOperation\(__vueGoContext, cache, 'refresh'/)
  for (const [statement, error] of [
    ['await cache.refresh(query)', /entry from cache.ensure/],
    ['await cache.cancel(entry)', /refresh/],
    ['const copy=cache', /direct query/],
    ['await cache.refresh(cache.ensure(itemQuery(42)))', /Expected string/],
    ['await Routine.parallel({ a: async () => await cache.refresh(entry) })', /directly|sequential/],
  ]) {
    const invalid = start + statement + ' })'
    add('middleware/item.go.ts', invalid)
    const input = { packageName: 'main', pages: await scan(), modules }
    assert.throws(() => compile(input), error)
    assert.throws(() => transform(invalid), error)
  }
})
