import { createSSRApp } from 'vue'
import { createPinia, type StateTree } from 'pinia'
import App from '../src/App.go.vue'
import type { ReadingList } from '../src/core/reading.go'

export function createApp(state: ReadingList, stores?: Record<string, StateTree>) {
  const pinia = createPinia()
  if (stores) pinia.state.value = stores
  const app = createSSRApp(App, { books: state.books }).use(pinia)
  return { app, pinia }
}
