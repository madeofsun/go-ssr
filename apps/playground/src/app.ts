import { createSSRApp } from 'vue'
import App from './App.vue'
import type { ReadingList } from './reading'

export function createApp(state: ReadingList) {
  return createSSRApp(App, { books: state.books })
}
