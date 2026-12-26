import { generate } from '@go-ssr/platform/generate'

await generate({ root: new URL('../', import.meta.url), modules: ['src/core/greeting.go.ts'] })
