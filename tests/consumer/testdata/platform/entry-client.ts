import { defineApp } from '@go-ssr/platform-vue'
import type { Middleware } from '@go-ssr/runtime/router'
import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import { routes } from 'vue-router/auto-routes'
import App from '../src/App.go.vue'

const app = defineApp({
  root: App,
  routes,
  middleware: import.meta.glob<Middleware>('../src/middleware/*.global.go.ts', { eager: true, import: 'default' }),
})

try {
  await app.mount()
} catch (error) {
  if (!isNavigationFailure(error, NavigationFailureType.aborted)) throw error
  document.getElementById('app')!.textContent = 'Navigation blocked.'
}
