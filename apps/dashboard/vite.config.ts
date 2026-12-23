import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vite'
import { createVuetify } from 'vuetify'
import { vueGo } from '@go-ssr/platform/vite'

const vuetifyCSS = fileURLToPath(import.meta.resolve('vuetify/dist/vuetify.min.css'))

const dashboard = defineConfig({
  optimizeDeps: { include: ['vuetify', 'vuetify/components'] },
  preview: { proxy: { '/api/portfolio': 'http://127.0.0.1:4182' } },
  plugins: [
    {
      name: 'dashboard-vuetify-styles',
      // The optimized component barrel imports every component's CSS. Use
      // Vuetify's bundled stylesheet for a single blocking request in dev.
      apply: 'serve',
      enforce: 'pre',
      resolveId(source) {
        if (source === 'vuetify/styles' || (source.includes('/vuetify/lib/') && source.endsWith('.css'))) {
          return vuetifyCSS
        }
      },
    },
    {
      name: 'dashboard-theme',
      transformIndexHtml() {
        const { theme } = createVuetify()
        return [
          {
            tag: 'style',
            attrs: { id: 'vuetify-theme-stylesheet' },
            children: theme.styles.value,
            injectTo: 'head',
          },
        ]
      },
    },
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
