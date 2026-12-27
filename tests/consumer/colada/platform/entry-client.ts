import { defineApp } from '@go-ssr/platform-vue'
import type { Middleware } from '@go-ssr/runtime/router'
import { routes } from 'vue-router/auto-routes'
import { useQueryCache } from '@pinia/colada'
import { greeting } from '../src/core/greeting.go'
import App from '../src/App.go.vue'

const app = defineApp({
  root: App,
  routes,
  navigationEndpoint: '/navigation',
  middleware: import.meta.glob<Middleware>('../src/middleware/*.global.go.ts', { eager: true, import: 'default' }),
})
await app.mount()
const cache = useQueryCache()
Object.assign(window, {
  invalidateGreeting: (target: string) => cache.invalidateQueries({ key: greeting(target).key }),
  refreshGreeting: (target: string) => cache.refresh(cache.ensure(greeting(target))),
  refreshProduct: () => app.refreshLoader('product'),
  refreshActive: () => app.refreshRoute(),
})
