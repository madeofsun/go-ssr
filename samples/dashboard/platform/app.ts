import { routes } from 'vue-router/auto-routes'
import { defineApp } from '@go-ssr/platform'
import { colada } from '@go-ssr/platform/colada'
import type { Middleware } from '@go-ssr/runtime/router'
import { createVuetify } from 'vuetify'
import App from '../src/App.go.vue'

export const app = defineApp({
  root: App,
  routes,
  colada,
  middleware: import.meta.glob<Middleware>('../src/middleware/*.global.go.ts', { eager: true, import: 'default' }),
  install(app, ssr) {
    app.use(createVuetify({ ssr }))
  },
})
