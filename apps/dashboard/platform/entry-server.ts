import { createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, type RouteRecordName } from 'vue-router'
import { createDashboardRouter } from './router'
import { createVuetify } from 'vuetify'
import { renderToString, type SSRContext } from 'vue/server-renderer'
import { provideSetup } from '@go-ssr/runtime/setup'
import App from '../src/App.go.vue'
import type { Portfolio } from '../src/core/portfolio.go'

export const renderPage = async (initialState: Portfolio, setup?: Record<string, unknown>) => {
  const pinia = createPinia()
  pinia.state.value = { portfolio: { model: initialState } }
  const router = createDashboardRouter(createMemoryHistory(), pinia)
  const failure = await router.push({ name: initialState.page as RouteRecordName })
  if (failure) throw failure
  const app = createSSRApp(App)
    .use(pinia)
    .use(router)
    .use(createVuetify({ ssr: true }))
  provideSetup(app, setup)
  const context: SSRContext = {}
  const html = await renderToString(app, context)
  return { html, stores: pinia.state.value, teleports: context.teleports ?? {} }
}

export const render = async (initialState: Portfolio) => {
  return (await renderPage(initialState)).html
}
