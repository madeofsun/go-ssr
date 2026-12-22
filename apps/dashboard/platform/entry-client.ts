import { createApp, createSSRApp } from 'vue'
import { createVuetify } from 'vuetify'
import 'vuetify/styles'
import '../src/style.css'
import DashboardHost from '../src/DashboardHost.client.vue'
import { provideSetup } from '@vue-go/runtime/setup'
import { Routine } from '@vue-go/runtime/async'
import { loadDashboard, type Portfolio } from '../src/core/portfolio.go'

async function start() {
  const payload = document.getElementById('portfolio')
  const initialState: Portfolio | null = payload
    ? JSON.parse(payload.textContent!)
    : await Routine.run(Routine.createContext(), loadDashboard, { page: 'Overview', range: '6M' })
  if (!initialState) throw new Error('Unexpected portfolio response')
  const mount = payload ? createSSRApp : createApp
  const app = mount(DashboardHost, { initialState, syncURL: !!payload })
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
