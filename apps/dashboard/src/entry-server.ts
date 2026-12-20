import { createSSRApp } from 'vue'
import { createVuetify } from 'vuetify'
import { renderToString } from 'vue/server-renderer'
import Root from './Root.vue'
import type { Portfolio } from './portfolio.go'

export function render(initialState: Portfolio) {
  return renderToString(createSSRApp(Root, { initialState }).use(createVuetify({ ssr: true })))
}
