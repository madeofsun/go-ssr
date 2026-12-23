import { generate } from '@go-ssr/platform/generate'

// The development binary also embeds the sample portfolio API.
if (process.argv[2] === '--dev') await import('../../portfolio-service/platform/generate.mjs')

await generate({
  root: new URL('../', import.meta.url),
  importPath: 'vue-go-ssr/apps/dashboard/dist-go',
  modules: ['src/stores/portfolio.go.ts', 'src/core/portfolio.go.ts'],
  components: {
    AssetLedger: 'src/components/AssetLedger.go.vue',
    AssetRows: 'src/components/AssetRows.go.vue',
    Comparison: 'src/components/Comparison.go.vue',
    WeeklyNote: 'src/components/WeeklyNote.go.vue',
    WeeklyContext: 'src/components/WeeklyContext.go.vue',
    ScenarioNote: 'src/components/ScenarioNote.go.vue',
  },
})
