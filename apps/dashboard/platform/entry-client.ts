import { createApp, createSSRApp } from 'vue'
import { createVuetify } from 'vuetify'
import 'vuetify/styles'
import '../src/style.css'
import Root from '../src/Root.vue'
import { Routine } from '@vue-go/runtime/async'
import { loadDashboard, type Portfolio } from '../src/portfolio.go'

async function start() {
  const payload = document.getElementById('portfolio')
  const initialState: Portfolio | null = payload
    ? JSON.parse(payload.textContent!)
    : await Routine.run(Routine.createContext(), loadDashboard, { page: 'Overview', range: '6M' })
  if (!initialState) throw new Error('Unexpected portfolio response')
  const mount = payload ? createSSRApp : createApp
  mount(Root, { initialState, syncURL: !!payload })
    .use(createVuetify({ ssr: !!payload }))
    .mount('#app')
}

void start().catch(() => {
  const root = document.getElementById('app')!
  const retry = document.createElement('button')
  retry.textContent = 'Retry'
  retry.onclick = () => location.reload()
  root.setAttribute('role', 'alert')
  root.replaceChildren('Could not load portfolio. ', retry)
})
