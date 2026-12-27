import { defineProject } from '@go-ssr/platform-vue/project'

export default defineProject({
  root: new URL('./', import.meta.url),
  vite: { platformDir: '.', clientEntry: '/platform/entry-client.ts' },
})
