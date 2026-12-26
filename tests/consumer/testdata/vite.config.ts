import { vueGo } from '@go-ssr/platform-vue/vite'

export default vueGo({ root: new URL('./', import.meta.url), precompress: false })
