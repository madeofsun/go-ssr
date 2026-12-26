import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import { readState } from '@go-ssr/platform-vue'
import { app } from './app'
import type { ReadingList } from '../src/core/reading.go'
import '../src/style.css'

const state = readState<ReadingList>('state')!
try {
  await app.mount({ props: { books: state.books } })
} catch (error) {
  if (!isNavigationFailure(error, NavigationFailureType.aborted)) throw error
  document.getElementById('app')!.textContent = 'Navigation blocked.'
}
