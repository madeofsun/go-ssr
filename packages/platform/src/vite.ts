import type { UserConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import VueRouter from 'vue-router/vite'
import { vueGoBoundaries, vueGoDev } from '@go-ssr/compiler-vue'
import { routing } from '@go-ssr/compiler-vue/routing'

type Options = { root: URL; tags: string[]; watch?: string[] }

export const vueGo = ({ root, tags, watch = [] }: Options): UserConfig => {
  const boundaries = vueGoBoundaries()
  return {
    clearScreen: false,
    plugins: [
      // Capture original sources for scoped CSS before the router injects props.
      boundaries,
      VueRouter(routing(root, boundaries.api.registerPages)),
      vue({
        features: { componentIdGenerator: boundaries.api.componentIdGenerator },
        template: { compilerOptions: { comments: false } },
      }),
      vueGoDev({
        tags,
        watch: [
          '../../packages/platform/go',
          '../../packages/runtime/go',
          '../../go-forks',
          '../../go.mod',
          '../../go.sum',
          ...watch,
        ],
      }),
    ],
    optimizeDeps: { include: ['vue', 'pinia', 'vue-router', 'vue-router/experimental'] },
    define: { __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: true },
  }
}
