import 'vuetify/styles'
import '../src/style.css'
import { app } from './app'

// Keep the standalone demo at /client while navigating the same pages.
const standalone = location.pathname === '/client'
void app.mount(standalone ? { initialRoute: { name: 'Overview' } } : {}).catch(() => {
  const root = document.getElementById('app')!
  const retry = document.createElement('button')
  retry.textContent = 'Retry'
  retry.onclick = () => location.reload()
  root.setAttribute('role', 'alert')
  root.replaceChildren('Could not load portfolio. ', retry)
})
