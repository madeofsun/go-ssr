import { createSSRApp } from 'vue'
import { createPinia, type StateTree } from 'pinia'
import { createRouter, type RouterHistory } from 'vue-router'
import { routes } from 'vue-router/auto-routes'
import App from '../src/App.go.vue'
import type { ReadingList } from '../src/core/reading.go'

export function createApp(state: ReadingList, history: RouterHistory, stores?: Record<string, StateTree>) {
  const pinia = createPinia()
  if (stores) pinia.state.value = stores
  const router = createRouter({ routes, history, strict: true, sensitive: true })
  const app = createSSRApp(App, { books: state.books }).use(pinia).use(router)
  return { app, pinia, router }
}
