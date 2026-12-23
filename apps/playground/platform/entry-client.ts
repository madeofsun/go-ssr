import { createWebHistory, isNavigationFailure, NavigationFailureType } from 'vue-router'
import { createApp, createNavigation } from './app'
import type { ReadingList } from '../src/core/reading.go'
import '../src/style.css'

const state: ReadingList = JSON.parse(document.getElementById('state')!.textContent!)
const stores = JSON.parse(document.getElementById('pinia-state')!.textContent!)
const navigation = createNavigation(createWebHistory(), stores)
const app = createApp(state, navigation)

try {
  await navigation.router.isReady()
  const route = navigation.router.currentRoute.value
  if (route.redirectedFrom) {
    // A client-only decision may require different page data.
    window.location.replace(route.fullPath)
  } else {
    app.mount('#app')
  }
} catch (error) {
  if (!isNavigationFailure(error, NavigationFailureType.aborted)) throw error
  document.getElementById('app')!.textContent = 'Navigation blocked.'
}
