import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { vueGoBoundaries } from '@vue-go/compiler-vue'

const boundaries = vueGoBoundaries()
export default defineConfig({
  plugins: [boundaries, vue({ features: { componentIdGenerator: boundaries.api.componentIdGenerator } })],
  define: { __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: true },
})
