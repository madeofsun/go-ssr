import { createRouter, START_LOCATION, type RouteLocationRaw, type RouterHistory } from 'vue-router'
import { routes } from 'vue-router/auto-routes'
import type { Pinia } from 'pinia'
import { createNavigationGuard, type Middleware } from '@go-ssr/runtime/router'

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

export const createDashboardRouter = (history: RouterHistory, pinia: Pinia) => {
  const router = createRouter({ routes, history, strict: true, sensitive: true })
  const app = { pinia, router }
  router.beforeEach(
    createNavigationGuard({
      app,
      globals,
      resolve: target => router.resolve(target as RouteLocationRaw, START_LOCATION),
    }),
  )

  return router
}
