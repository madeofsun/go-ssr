import '../src/style.css'
import { createApp } from 'vue'
import { publicError } from '@go-ssr/runtime/errors'
import ErrorPage from '../src/Error.go.vue'
import { plugins } from '../.go-ssr/templates/registrations.client'
import { createDashboard } from './app'

const app = createDashboard(plugins)

// Keep the standalone demo at /client while navigating the same pages.
const standalone = location.pathname === '/client'
void app.mount(standalone ? { initialRoute: { name: 'Overview' } } : {}).catch(error => {
  // Before the layout mounts there is no inline navigation handler.
  if (!standalone) {
    createApp(ErrorPage, publicError(error)).mount('#app')
    return
  }

  const root = document.getElementById('app')!
  const retry = document.createElement('button')
  retry.textContent = 'Retry'
  retry.onclick = () => location.reload()
  root.setAttribute('role', 'alert')
  root.replaceChildren('Could not load portfolio. ', retry)
})
