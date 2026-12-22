import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import VueRouter from 'vue-router/vite'
import { vueGoBoundaries } from '@vue-go/compiler-vue'
import { routing } from './platform/routing.mjs'

const boundaries = vueGoBoundaries()
export default defineConfig({
  plugins: [
    // Capture original sources for scoped CSS before the router injects props.
    boundaries,
    VueRouter(routing(undefined, boundaries.api.registerPages)),
    vue({ features: { componentIdGenerator: boundaries.api.componentIdGenerator } }),
  ],
  define: { __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: true },
})
