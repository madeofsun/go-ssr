import { createSSRApp } from 'vue'
import App from '../src/App.go.vue'
import type { ReadingList } from '../src/reading.go'

export function createApp(state: ReadingList) {
  return createSSRApp(App, { books: state.books })
}
