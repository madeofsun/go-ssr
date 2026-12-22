import { createSSRApp } from 'vue'
import { createVuetify } from 'vuetify'
import { renderToString, type SSRContext } from 'vue/server-renderer'
import { provideSetup } from '@vue-go/runtime/setup'
import App from '../src/App.go.vue'
import type { Portfolio } from '../src/core/portfolio.go'

export async function renderPage(initialState: Portfolio, setup?: Record<string, unknown>) {
  const app = createSSRApp(App, { model: initialState, status: '' }).use(createVuetify({ ssr: true }))
  provideSetup(app, setup)
  const context: SSRContext = {}
  const html = await renderToString(app, context)
  return { html, teleports: context.teleports ?? {} }
}

export async function render(initialState: Portfolio) {
  return (await renderPage(initialState)).html
}
