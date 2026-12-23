import { vueGo } from '@go-ssr/platform/vite'

export default vueGo({
  root: new URL('./', import.meta.url),
  tags: ['playground'],
  watch: ['../../packages/platform/go', '../../packages/runtime/go', '../../go-forks', '../../tests/fixtures'],
})
