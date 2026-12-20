import { createSSRApp } from 'vue'
import { createVuetify } from 'vuetify'
import { renderToString } from 'vue/server-renderer'
import Root from '../src/Root.vue'
import type { Portfolio } from '../src/portfolio.go'

export function render(initialState: Portfolio) {
  return renderToString(createSSRApp(Root, { initialState }).use(createVuetify({ ssr: true })))
}
