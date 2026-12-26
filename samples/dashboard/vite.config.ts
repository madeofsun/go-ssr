import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vite'
import { createVuetify } from 'vuetify'
import { vueGo } from '@go-ssr/platform-vue/vite'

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
  ],
  ssr: { noExternal: ['vuetify'] },
})

export default mergeConfig(
  vueGo({
    root: new URL('./', import.meta.url),
    tags: ['dashboard', 'portfolio'],
    notices: {
      'Inter variable font': new URL('./node_modules/@fontsource-variable/inter/LICENSE', import.meta.url),
      'Lucide icons': new URL('./node_modules/lucide-static/LICENSE', import.meta.url),
      'Vuetify APCA': new URL('./licenses/APCA.txt', import.meta.url),
    },
    watch: [
      '../../packages/platform-vue/go',
      '../../packages/runtime/go',
      '../../go-forks',
      '../portfolio-service/platform/api',
      '../portfolio-service/src',
    ],
  }),
  dashboard,
)
