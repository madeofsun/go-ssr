import { createPinia, defineStore } from 'pinia'
import { h } from 'vue'
import { defineApp, definePlugin, usePluginServices } from '@go-ssr/platform-vue'

const useCounter = defineStore('counter', { state: () => ({ count: 0 }) })

// This adapter uses its own Pinia root and the same public API as an external package.
const externalPinia = definePlugin({
  name: 'external-pinia',
  setup(ctx) {
    const pinia = createPinia()
    const state = ctx.read('external-pinia:stores')
    if (state) pinia.state.value = state
    ctx.afterRender('external-pinia:stores', () => pinia.state.value)
    return { provide: { externalPinia: pinia } }
  },
})

const consumer = definePlugin({
  dependsOn: ['external-pinia'],
  setup(ctx) {
    const store = useCounter(ctx.services.externalPinia)
    const initial = { greeting: '</script><script>window.injected = true</script>' }
    ctx.publish('fixture:setup', initial)
    const received = ctx.read('fixture:setup')
    if (!ctx.ssr && (store.count !== 7 || received?.greeting !== initial.greeting)) {
      throw new Error('Public state did not reach the consumer before setup')
    }
    initial.greeting = 'mutated after publishing'
    return { provide: { store, privateValue: 'server credentials' } }
  },
})

const root = {
  setup() {
    const { store } = usePluginServices()
    if (typeof window === 'undefined') store.count = 7
    return () => h('p', store.count)
  },
}

export const app = defineApp({
  root,
  routes: [{ path: '/', component: {} }],
  middleware: {},
  plugins: { '01-consumer.ts': consumer, '10-external-pinia.ts': externalPinia },
})

if (typeof window !== 'undefined') {
  window.ssrNode = document.querySelector('#app p')
  await app.mount()
}
