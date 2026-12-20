import { createSSRApp } from 'vue'
import App from './App.go.vue'
import type { ReadingList } from './reading.go'

export function createApp(state: ReadingList) {
  return createSSRApp(App, { books: state.books })
}
