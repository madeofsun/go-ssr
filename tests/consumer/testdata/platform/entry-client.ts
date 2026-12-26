import { defineApp } from '@go-ssr/platform'
import { routes } from 'vue-router/auto-routes'
import App from '../src/App.go.vue'

const app = defineApp({ root: App, routes, middleware: {} })
await app.mount()
