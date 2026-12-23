import { createSSRApp } from 'vue'
import { createPinia, type StateTree } from 'pinia'
import { createRouter, START_LOCATION, type RouteLocationRaw, type RouterHistory } from 'vue-router'
import { routes } from 'vue-router/auto-routes'
import { createNavigationGuard, type Middleware } from '@go-ssr/runtime/router'
import App from '../src/App.go.vue'
import type { ReadingList } from '../src/core/reading.go'

declare module 'vue-router' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- Merge with Vue Router's RouteMeta.
  interface RouteMeta {
    middleware?: readonly Middleware[]
  }
}

const files = import.meta.glob<Middleware>('../src/middleware/*.global.go.ts', { eager: true, import: 'default' })
const globals = Object.keys(files)
  .sort()
  .map(file => files[file]!)

export const createNavigation = (history: RouterHistory, stores?: Record<string, StateTree>, signal?: AbortSignal) => {
  const pinia = createPinia()
  if (stores) pinia.state.value = stores
  const router = createRouter({ routes, history, strict: true, sensitive: true })
  const app = { pinia, router }
  router.beforeEach(
    createNavigationGuard({
      app,
      globals,
      signal,
      // Redirects supply their own params, independent of the previous route.
      resolve: target => router.resolve(target as RouteLocationRaw, START_LOCATION),
    }),
  )

  return app
}

export const createApp = (state: ReadingList, { pinia, router }: ReturnType<typeof createNavigation>) => {
  return createSSRApp(App, { books: state.books }).use(pinia).use(router)
}
