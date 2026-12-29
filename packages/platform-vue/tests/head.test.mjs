import assert from 'node:assert/strict'
import test from 'node:test'
import { h } from 'vue'
import { defineApp } from '@go-ssr/platform-vue'
import { renderPage } from '@go-ssr/platform-vue/server'
import { useHead } from '@unhead/vue'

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
