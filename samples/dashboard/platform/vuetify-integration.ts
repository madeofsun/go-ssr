import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { createVuetify } from 'vuetify'
import { defineModule } from '@go-ssr/platform-vue/project'
import type { CompilerIntegration } from '@go-ssr/platform-vue/vite'

export const vuetifyIntegration = {
  source: 'vuetify/components',
  goImport: 'github.com/madeofsun/go-ssr/go-forks/vuetify',
  types: new URL('./vuetify.integration.d.ts', import.meta.url),
  include: ['VAvatar', 'VBtn', 'VCard', 'VChip', 'VTable'],
  components: {
    VAvatar: { attributes: ['class'] },
    VBtn: { attributes: ['class', 'aria-label'], listeners: ['onClick'] },
    VCard: { attributes: ['class'] },
    VChip: { attributes: ['class'] },
    VTable: { attributes: ['class'] },
  },
} satisfies CompilerIntegration

const vuetifyCSS = fileURLToPath(import.meta.resolve('vuetify/dist/vuetify.min.css'))

const vuetifyConfig = defineConfig({
  optimizeDeps: { include: ['vuetify', 'vuetify/components'] },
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
        return null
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

export const vuetifyModule = defineModule({
  name: 'dashboard-vuetify',
  setup(_, ctx) {
    ctx.addCompilerIntegration(vuetifyIntegration)
    ctx.addCSS('vuetify/styles')
    ctx.extendViteConfig(vuetifyConfig)
    ctx.addTemplate({
      filename: 'install-vuetify.ts',
      contents: `import { createVuetify } from 'vuetify'
import type { App } from 'vue'

export const installVuetify = (app: App, ssr: boolean) => {
  app.use(createVuetify({ ssr }))
}
`,
    })
  },
})
