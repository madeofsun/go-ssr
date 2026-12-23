import { vueGo } from '@go-ssr/platform/vite'

export default vueGo({
  root: new URL('./', import.meta.url),
  tags: ['playground'],
  watch: ['../../tests/fixtures'],
})
