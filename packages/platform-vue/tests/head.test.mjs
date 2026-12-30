import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { h } from 'vue'
import { compile } from '@go-ssr/compiler-vue'
import { defineApp } from '@go-ssr/platform-vue'
import { renderPage } from '@go-ssr/platform-vue/server'
import { useHead, useHeadSafe, useSeoMeta } from '@unhead/vue'

for (const delayed of ['first', 'second']) {
  test(`reference SSR keeps head entries in tree order when the ${delayed} subtree finishes last`, async () => {
    const ready = Promise.withResolvers()
    const subtree = title => ({
      async setup() {
        if (title === delayed) await ready.promise
        return () =>
          h({
            setup() {
              useHead({ title, meta: [{ name: 'description', content: title }] })
              if (title !== delayed) ready.resolve()
              return () => h('p', title)
            },
          })
      },
    })
    const app = defineApp({
      root: { render: () => h('main', [h(subtree('first')), h(subtree('second'))]) },
      routes: [{ path: '/', component: {} }],
      middleware: {},
    })

    const { head } = await renderPage(await app.navigate('/'))

    assert.match(head.headTags, /<title>second<\/title>/)
    assert.match(head.headTags, /<meta name="description" content="second">/)
  })
}

const setupSeo = props => {
  useSeoMeta({
    title: props.site,
    titleTemplate: '%s | News',
    ogSiteName: () => props.site,
    articlePublishedTime: '2026-03-01',
    twitterCard: 'summary',
    twitterImage: { url: props.image, alt: props.site },
    articleTag: ['science', 'nature'],
    robots: { index: false, follow: true, maxSnippet: -1 },
    ogImage: [
      { url: props.image, width: props.width, height: 630, alt: () => props.site },
      { url: '/second.png', width: 400, alt: 'Second' },
    ],
    themeColor: [
      { content: 'white', media: '(prefers-color-scheme: light)' },
      { content: 'black', media: '(prefers-color-scheme: dark)' },
    ],
    refresh: '30',
  })
}

test('one compiled SEO entry matches Vue SSR for different requests', async t => {
  // Use the same setup body for the compiler and Vue, including the getters.
  const setup = setupSeo.toString()
  const source = `<script setup lang="ts">
    import { useSeoMeta } from '@unhead/vue'
    const props = defineProps<{
      site: string
      image: string
      width: number
    }>()
    ${setup.slice(setup.indexOf('{') + 1, setup.lastIndexOf('}'))}
  </script><template><p /></template>`
  const views = compile({
    packageName: 'main',
    components: { Demo: { filename: 'Demo.go.vue', source, exported: true } },
  })
  const dir = mkdtempSync(join(tmpdir(), 'seo-native-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const main = join(dir, 'main.go')
  const component = join(dir, 'views.go')
  writeFileSync(component, views)
  writeFileSync(
    main,
    `package main
import (
  "encoding/json"
  "fmt"
  "os"
  "github.com/madeofsun/go-ssr/packages/runtime/go/ssr"
)
func main() {
  var requests []DemoProps
  if err := json.NewDecoder(os.Stdin).Decode(&requests); err != nil {
    panic(err)
  }
  for _, props := range requests {
    var out ssr.Buffer
    RenderDemo(&out, &props)
    title, tags := out.HeadHTML()
    fmt.Println("<title>" + *title + "</title>" + tags)
  }
}`,
  )

  const requests = [
    { site: 'Field', image: '/field.png', width: 1200 },
    { site: 'River', image: '/river.png', width: 900 },
    { site: '', image: '', width: 0 },
  ]
  const html = execFileSync('go', ['run', main, component], { input: JSON.stringify(requests), encoding: 'utf8' })
  const rendered = html.trim().split('\n')

  for (const [index, props] of requests.entries()) {
    const app = defineApp({
      root: {
        setup() {
          setupSeo(props)
          return () => h('p')
        },
      },
      routes: [{ path: '/', component: {} }],
      middleware: {},
    })
    const { head } = await renderPage(await app.navigate('/'))
    assert.equal(rendered[index], head.headTags.replaceAll('\n', ''))
  }
})

const compileSeo = fields => {
  const source = `<script setup lang="ts">
    import { useSeoMeta } from '@unhead/vue'
    const props = defineProps<{ visible: boolean }>()
    useSeoMeta({ ${fields} })
  </script><template><p /></template>`
  return compile({ packageName: 'main', components: { Demo: { filename: 'Demo.go.vue', source } } })
}

test('Unhead resolves priority and duplicate SEO keys before Go generation', () => {
  const code = compileSeo("ogTitle: 'old', description: 'news', charset: 'utf-8', 'og:title': 'latest'")

  assert.doesNotMatch(code, /"old"/)
  assert.match(code, /Charset: ssr.Some\("utf-8"\).*Property: "og:title", Content: "latest".*Name: "description"/s)
})

test('packed SEO directives reject request-dependent fields at the call site', () => {
  assert.throws(() => compileSeo('robots: { index: props.visible }'), /Use literal fields in a packed robots object/)
})

const nativeHead = (t, script, calls) => {
  const dir = mkdtempSync(join(tmpdir(), 'native-head-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'head.go')
  const main = join(dir, 'main.go')
  const source = `<script setup lang="ts">
    import { useHead, useHeadSafe, useSeoMeta } from '@unhead/vue'
    const props = defineProps<{ site: string }>()
    ${script}
  </script><template><p /></template>`
  writeFileSync(
    file,
    compile({ packageName: 'main', components: { Demo: { filename: 'Demo.go.vue', source, exported: true } } }),
  )
  writeFileSync(
    main,
    `package main
    import ("fmt"; "github.com/madeofsun/go-ssr/packages/runtime/go/ssr")
    func main() {
      var out ssr.Buffer
      ${calls}
    }`,
  )
  return execFileSync('go', ['run', main, file], { encoding: 'utf8' })
}

for (const api of ['useHead', 'useSeoMeta']) {
  test(`${api} resolves a function title template against the final title or its absence`, t => {
    const script = api + '({ titleTemplate: title => title ? `${title} | ${props.site}` : props.site })'
    const result = nativeHead(
      t,
      script,
      `
      RenderDemo(&out, &DemoProps{Site:"Shop"})
      fmt.Print(*out.ResolveHead().Title)
      out.UseHead(ssr.Head{Title:ssr.Some("Books")})
      doc := out.ResolveHead()
      fmt.Print("/", *doc.Title, doc.Tags)
    `,
    )
    assert.equal(result, 'Shop/Books | Shop')
  })
}

const setupTags = props => {
  useHead({
    title: 'News',
    base: { href: '/' },
    meta: [
      { name: 'theme-color', media: 'light', content: 'white' },
      { name: 'theme-color', media: 'dark', content: 'black' },
      { name: 'description', content: 'original' },
      { charset: 'utf-8' },
      { name: 'viewport', content: 'width=device-width' },
      { name: 'keywords', content: 'high', tagPriority: 'high' },
    ],
    link: [
      { rel: 'alternate', hreflang: 'en', href: '/en' },
      { rel: 'preload', as: 'font', href: '/font', type: 'font/woff2', crossorigin: '' },
      { rel: 'icon', href: '/old', key: 'icon', sizes: '32x32' },
    ],
    script: [
      {
        type: 'application/ld+json',
        textContent: { '@context': 'https://schema.org', name: props.site, list: [1, true] },
      },
      { src: '/app.js', defer: true },
    ],
    style: [{ textContent: 'body { color: red }' }],
    noscript: [{ innerHTML: '<p>Enable JS</p>' }],
  })
  useHead({
    link: [
      { rel: 'alternate', hreflang: 'en', href: '/english' },
      { rel: 'icon', href: '/new', key: 'icon' },
    ],
    meta: [
      { name: 'keywords', content: 'low', tagPriority: 'low' },
      { name: 'description', content: 'new' },
      { name: 'top', content: 'priority', tagPriority: 1 },
    ],
  })
}

const setupSafe = props => {
  useHeadSafe({
    title: 'Safe',
    htmlAttrs: { lang: 'en', id: 'hidden', 'data-theme': 'night' },
    bodyAttrs: { id: 'hidden', class: 'body', 'aria-label': 'hidden' },
    meta: [
      { name: 'description', content: 'visible', onclick: 'forbidden' },
      { 'http-equiv': 'refresh', content: 'redirect' },
    ],
    link: [
      { rel: 'icon', href: '/icon', type: 'image/png', title: 'omit' },
      { rel: 'icon', href: props.site },
      { rel: 'preload', href: '/preload' },
      { rel: 'canonical', href: '/url' },
    ],
    script: [{ type: 'application/ld+json', textContent: { name: props.site } }, { src: '/external' }],
    style: [{ innerHTML: 'body{}' }],
    base: { href: '/' },
    noscript: [{ textContent: 'unsafe' }],
  })
}

for (const setup of [setupTags, setupSafe]) {
  test(`${setup.name} agrees with Unhead during native and Vue SSR`, async t => {
    const body = setup.toString()
    const script = body.slice(body.indexOf('{') + 1, body.lastIndexOf('}'))
    const props = { site: setup === setupSafe ? 'JaVa%53cript&colon;alert(1)' : '</script><img src=x>' }
    const result = nativeHead(
      t,
      script,
      `
      RenderDemo(&out, &DemoProps{Site:${JSON.stringify(props.site)}})
      doc := out.ResolveHead()
      fmt.Print(doc.Tags[:doc.TitleOffset],"<title>",*doc.Title,"</title>",doc.Tags[doc.TitleOffset:])
      fmt.Print("|", doc.HTMLAttrs["id"], doc.BodyAttrs["id"], doc.HTMLAttrs["lang"], doc.BodyAttrs["class"], doc.HTMLAttrs["data-theme"])
    `,
    )

    const app = defineApp({
      root: {
        setup() {
          setup(props)
          return () => h('p')
        },
      },
      routes: [{ path: '/', component: {} }],
      middleware: {},
    })
    const { head } = await renderPage(await app.navigate('/'))
    assert.equal(result, head.headTags.replaceAll('\n', '') + '|' + (setup === setupSafe ? 'enbodynight' : ''))
  })
}
