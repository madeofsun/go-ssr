import { defineApp } from '@go-ssr/platform-vue'
import { colada } from '@go-ssr/platform-vue/colada'
import type { Middleware } from '@go-ssr/runtime/router'
import { routes } from 'vue-router/auto-routes'
import { middleware, plugins } from '../.go-ssr/templates/registrations.client'
import App from '../src/App.go.vue'

const app = defineApp({
  root: App,
  routes,
  colada,
  plugins,
  middleware: {
    ...middleware,
    ...import.meta.glob<Middleware>('../src/middleware/*.global.go.ts', { eager: true, import: 'default' }),
  },
})

await app.mount()
