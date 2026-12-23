import { createApp, createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createWebHistory } from 'vue-router'
import { createVuetify } from 'vuetify'
import 'vuetify/styles'
import '../src/style.css'
import App from '../src/App.go.vue'
import { provideSetup } from '@go-ssr/runtime/setup'
import { createDashboardRouter } from './router'

const start = async () => {
  const payload = document.getElementById('pinia-state')
  const pinia = createPinia()
  if (payload) pinia.state.value = JSON.parse(payload.textContent!)

  // Keep the standalone demo at /client while navigating the same pages.
  const standalone = location.pathname === '/client'
  const router = createDashboardRouter(standalone ? createMemoryHistory() : createWebHistory(), pinia)
  if (standalone && (await router.push({ name: 'Overview' }))) throw new Error('Navigation blocked')
  const mount = payload ? createSSRApp : createApp
  const app = mount(App).use(pinia).use(router)
  await router.isReady()
  const setup = document.getElementById('setup-data')
  provideSetup(app, setup ? JSON.parse(setup.textContent!) : {})
  app.use(createVuetify({ ssr: !!payload })).mount('#app')
}

void start().catch(() => {
  const root = document.getElementById('app')!
  const retry = document.createElement('button')
  retry.textContent = 'Retry'
  retry.onclick = () => location.reload()
  root.setAttribute('role', 'alert')
  root.replaceChildren('Could not load portfolio. ', retry)
})
