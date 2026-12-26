import { vueGo } from '@go-ssr/platform-vue/vite'

export default vueGo({
  root: new URL('./', import.meta.url),
  tags: ['playground'],
  watch: ['../../packages/platform-vue/go', '../../packages/runtime/go', '../../go-forks', '../../tests/fixtures'],
})
