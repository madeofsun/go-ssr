import { createSSRApp } from 'vue'
import { createVuetify } from 'vuetify'
import { renderToString, type SSRContext } from 'vue/server-renderer'
import { provideSetup } from '@vue-go/runtime/setup'
import Root from '../src/Root.go.vue'
import type { Portfolio } from '../src/portfolio.go'

export async function renderPage(initialState: Portfolio, setup?: Record<string, unknown>) {
  const app = createSSRApp(Root, { model: initialState, status: '' }).use(createVuetify({ ssr: true }))
  provideSetup(app, setup)
  const context: SSRContext = {}
  const html = await renderToString(app, context)
  return { html, teleports: context.teleports ?? {} }
}

export async function render(initialState: Portfolio) {
  return (await renderPage(initialState)).html
}
