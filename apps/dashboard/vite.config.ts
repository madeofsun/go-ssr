import { readFileSync } from 'node:fs'
import { defineConfig, mergeConfig } from 'vite'
import { vueGo } from '@go-ssr/platform/vite'

const dashboard = defineConfig({
  optimizeDeps: { include: ['vuetify', 'vuetify/components'] },
  preview: { proxy: { '/api/portfolio': 'http://127.0.0.1:4182' } },
  plugins: [
    {
      name: 'dashboard-notices',
      generateBundle() {
        const licenses = [
          'vue/LICENSE',
          'pinia/LICENSE',
          'vue-router/LICENSE',
          'vuetify/LICENSE.md',
          'lucide-static/LICENSE',
          'simple-icons/LICENSE.md',
          '@fontsource-variable/inter/LICENSE',
        ]
        const source = licenses
          .map(file => file + '\n' + readFileSync(new URL('./node_modules/' + file, import.meta.url), 'utf8'))
          .join('\n\n')
        this.emitFile({ type: 'asset', fileName: 'assets/NOTICES.txt', source })
      },
    },
  ],
  ssr: { noExternal: ['vuetify'] },
})

export default mergeConfig(
  vueGo({
    root: new URL('./', import.meta.url),
    tags: ['dashboard', 'portfolio'],
    watch: ['../portfolio-service/platform/api', '../portfolio-service/src'],
  }),
  dashboard,
)
