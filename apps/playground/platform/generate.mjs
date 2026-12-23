import { generate } from '@go-ssr/platform/generate'

await generate({
  root: new URL('../', import.meta.url),
  importPath: 'vue-go-ssr/apps/playground/dist-go',
  modules: ['src/stores/counter.go.ts', 'src/core/reading.go.ts', 'src/utils/format.go.ts'],
  components: {
    ReadingCard: 'src/components/ReadingCard.go.vue',
    BookRow: 'src/components/BookRow.go.vue',
    Counter: 'src/components/Counter.go.vue',
  },
})
