import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import VueRouter from 'vue-router/vite'
import { vueGoBoundaries, vueGoDev } from '@go-ssr/compiler-vue'
import { routing } from '@go-ssr/compiler-vue/routing'

const boundaries = vueGoBoundaries()
export default defineConfig({
  clearScreen: false,
  plugins: [
    // Capture original sources for scoped CSS before the router injects props.
    boundaries,
    VueRouter(routing(new URL('./', import.meta.url), boundaries.api.registerPages)),
    vue({
      features: { componentIdGenerator: boundaries.api.componentIdGenerator },
      template: { compilerOptions: { comments: false } },
    }),
    vueGoDev({ tags: ['playground'], watch: ['../../go', '../../tests/fixtures', '../../go.mod', '../../go.sum'] }),
  ],
  optimizeDeps: { include: ['vue-router/experimental'] },
  define: { __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: true },
})
