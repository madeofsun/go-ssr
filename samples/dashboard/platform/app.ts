import { routes } from 'vue-router/auto-routes'
import { defineApp, type Plugin } from '@go-ssr/platform-vue'
import type { Middleware } from '@go-ssr/runtime/router'
import { installVuetify } from '../.go-ssr/templates/install-vuetify'
import App from '../src/App.go.vue'
import ErrorPage from '../src/Error.go.vue'

export const createDashboard = (plugins: Record<string, Plugin>) =>
  defineApp({
    root: App,
    errorPage: ErrorPage,
    navigationErrors: 'inline',
    plugins,
    routes: [
      ...routes,
      { path: '/:pathMatch(.*)*', component: ErrorPage, props: { statusCode: 404, statusMessage: 'Not Found' } },
    ],
    navigationEndpoint: '/api/navigation',
    middleware: import.meta.glob<Middleware>('../src/middleware/*.global.go.ts', { eager: true, import: 'default' }),
    install: installVuetify,
  })
