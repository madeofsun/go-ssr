import { defineProject } from '@go-ssr/platform-vue/project'
import { vuetifyModule } from './vuetify-integration.ts'

export const project = defineProject({
  root: new URL('../', import.meta.url),
  sharedSources: ['src/stores/portfolio.go.ts', 'src/core/portfolio.go.ts'],
  modules: [vuetifyModule()],
  vite: {
    tags: ['dashboard', 'portfolio'],
    notices: {
      'Inter variable font': new URL('../node_modules/@fontsource-variable/inter/LICENSE', import.meta.url),
      'Lucide icons': new URL('../node_modules/lucide-static/LICENSE', import.meta.url),
      'Vuetify APCA': new URL('../licenses/APCA.txt', import.meta.url),
    },
    watch: [
      '../../packages/platform-vue/go',
      '../../packages/runtime/go',
      '../../go-forks',
      '../portfolio-service/platform/api',
      '../portfolio-service/src',
    ],
  },
})
