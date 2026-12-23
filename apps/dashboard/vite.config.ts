import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import VueRouter from 'vue-router/vite'
import { routing } from '@vue-go/compiler-vue/routing'
import { vueGoBoundaries } from '@vue-go/compiler-vue'

const boundaries = vueGoBoundaries()

export default defineConfig({
  preview: { proxy: { '/api/portfolio': 'http://127.0.0.1:4182' } },
  plugins: [
    boundaries,
    VueRouter(routing(new URL('./', import.meta.url), boundaries.api.registerPages)),
    vue({ features: { componentIdGenerator: boundaries.api.componentIdGenerator } }),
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
          .map(
            (file) => file + '\n' + readFileSync(new URL('./node_modules/' + file, import.meta.url), 'utf8'),
          )
          .join('\n\n')
        this.emitFile({ type: 'asset', fileName: 'assets/NOTICES.txt', source })
      },
    },
  ],
  define: { __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: true },
  ssr: { noExternal: ['vuetify'] },
})
