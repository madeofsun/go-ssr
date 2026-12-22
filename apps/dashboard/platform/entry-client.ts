import { createApp, createSSRApp } from 'vue'
import { createPinia } from 'pinia'
import { createVuetify } from 'vuetify'
import 'vuetify/styles'
import '../src/style.css'
import App from '../src/App.go.vue'
import { provideSetup } from '@vue-go/runtime/setup'
import { usePortfolioStore } from '../src/stores/portfolio.go'

async function start() {
  const payload = document.getElementById('pinia-state')
  const pinia = createPinia()
  if (payload) {
    pinia.state.value = JSON.parse(payload.textContent!)
  } else {
    const portfolio = usePortfolioStore(pinia)
    if (!await portfolio.initialize({ page: 'Overview', range: '6M' })) {
      throw new Error('Unexpected portfolio response')
    }
  }
  const mount = payload ? createSSRApp : createApp
  const app = mount(App, { syncURL: !!payload }).use(pinia)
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
