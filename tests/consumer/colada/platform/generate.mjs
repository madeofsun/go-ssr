import { generate } from '@go-ssr/platform-vue/generate'

await generate({ root: new URL('../', import.meta.url), modules: ['src/core/greeting.go.ts'] })
