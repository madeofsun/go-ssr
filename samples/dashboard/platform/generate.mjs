import { generate } from '@go-ssr/platform-vue/generate'

// The development binary also embeds the sample portfolio API.
if (process.argv[2] === '--dev') await import('../../portfolio-service/platform/generate.mjs')

await generate({
  root: new URL('../', import.meta.url),
  modules: ['src/stores/portfolio.go.ts', 'src/core/portfolio.go.ts'],
})
