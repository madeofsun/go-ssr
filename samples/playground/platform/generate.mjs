import { generate } from '@go-ssr/platform-vue/generate'

await generate({
  root: new URL('../', import.meta.url),
  sharedSources: ['src/stores/counter.go.ts', 'src/core/reading.go.ts', 'src/utils/format.go.ts'],
})
