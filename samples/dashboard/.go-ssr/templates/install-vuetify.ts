import { createVuetify } from 'vuetify'
import type { App } from 'vue'

export const installVuetify = (app: App, ssr: boolean) => {
  app.use(createVuetify({ ssr }))
}
