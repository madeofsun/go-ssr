import { createApp, createSSRApp } from 'vue'
import { createVuetify } from 'vuetify'
import 'vuetify/styles'
import './style.css'
import Root from './Root.vue'
import { cash, history, initial, portfolio } from './data'
import type { Portfolio } from './portfolio.go'

const payload = document.getElementById('portfolio')
const initialState: Portfolio = payload ? JSON.parse(payload.textContent!) : portfolio(initial, cash, history)
const mount = payload ? createSSRApp : createApp
mount(Root, { initialState })
  .use(createVuetify({ ssr: !!payload }))
  .mount('#app')
